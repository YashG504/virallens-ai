import { and, asc, cosineDistance, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { chunks, documentVersions, documents } from "../db/schema.js";
import { env } from "../config/env.js";
import { embedTexts } from "../ingest/embeddings.js";

const RRF_K = 60;
const VECTOR_LIMIT = 20;
const FTS_LIMIT = 20;
const FINAL_LIMIT = 8;

export interface RetrievalChunk {
  id: string;
  documentId: string;
  versionId: string;
  chunkIndex: number;
  pageStart: number | null;
  pageEnd: number | null;
  heading: string | null;
  content: string;
  contentType: string;
}

export interface RetrievalResult {
  chunks: Array<{ chunk: RetrievalChunk; rrfScore: number }>;
  lowConfidence: boolean;
}

export interface RetrieveParams {
  documentIds?: string[];
}

interface BaseRow {
  id: string;
  userId: string;
  documentId: string;
  versionId: string;
  chunkIndex: number;
  pageStart: number | null;
  pageEnd: number | null;
  heading: string | null;
  content: string;
  contentType: string;
}

function toChunk(row: BaseRow): RetrievalChunk {
  return {
    id: row.id,
    documentId: row.documentId,
    versionId: row.versionId,
    chunkIndex: row.chunkIndex,
    pageStart: row.pageStart,
    pageEnd: row.pageEnd,
    heading: row.heading,
    content: row.content,
    contentType: row.contentType,
  };
}

/**
 * Retrieve the most relevant chunks for a user's query.
 *
 * Only chunks belonging to the requesting user AND only chunks from each
 * document's *current* version are considered. Results from vector search
 * (cosine similarity) and Postgres full-text search are merged with
 * Reciprocal Rank Fusion (RRF) and the top 8 are returned.
 *
 * A `lowConfidence` flag is set when the best vector similarity falls below
 * `RETRIEVAL_MIN_SIMILARITY` (or when no vector results exist at all).
 *
 * @param userId - The owning user (enforced in every query).
 * @param query - The user's question.
 * @param params - Optional `documentIds` to scope retrieval.
 * @param embedQuery - Embedding function (injectable for testing).
 */
export async function retrieve(
  userId: string,
  query: string,
  params: RetrieveParams = {},
  embedQuery: (texts: string[]) => Promise<number[][]> = (texts) =>
    embedTexts(texts, { taskType: "RETRIEVAL_QUERY" })
): Promise<RetrievalResult> {
  if (!query.trim()) {
    return { chunks: [], lowConfidence: true };
  }

  const [queryEmbedding] = await embedQuery([query]);

  // Base filter: chunks must belong to the requesting user and must be from
  // the current version of their document. All three tables are joined and
  // all three user_id columns are constrained to the requesting user so a
  // user can never read another user's chunks via a version/document join.
  const currentVersionFilter = and(
    eq(chunks.userId, userId),
    eq(documentVersions.userId, userId),
    eq(documents.userId, userId),
    eq(documents.currentVersionId, documentVersions.id)
  );

  const docIdFilter = params.documentIds && params.documentIds.length > 0
    ? inArray(chunks.documentId, params.documentIds)
    : undefined;

  const vectorFilters = [currentVersionFilter, sql`${chunks.embedding} IS NOT NULL`];
  if (docIdFilter) {
    vectorFilters.push(docIdFilter);
  }

  // ---- Vector search (cosine, top 20) ----
  const distanceExpr = cosineDistance(chunks.embedding, queryEmbedding);
  const vectorRows = await db
    .select({
      id: chunks.id,
      userId: chunks.userId,
      documentId: chunks.documentId,
      versionId: chunks.versionId,
      chunkIndex: chunks.chunkIndex,
      pageStart: chunks.pageStart,
      pageEnd: chunks.pageEnd,
      heading: chunks.heading,
      content: chunks.content,
      contentType: chunks.contentType,
      distance: sql<number>`(${distanceExpr})::float8`,
    })
    .from(chunks)
    .innerJoin(documentVersions, eq(chunks.versionId, documentVersions.id))
    .innerJoin(documents, eq(documentVersions.documentId, documents.id))
    .where(and(...vectorFilters))
    .orderBy(asc(distanceExpr))
    .limit(VECTOR_LIMIT);

  // ---- Full-text search (websearch_to_tsquery, top 20) ----
  const tsQuery = sql`websearch_to_tsquery('english', ${query.trim()})`;
  const rankExpr = sql<number>`ts_rank_cd(${chunks.tsv}, ${tsQuery})::float8`;

  const ftsFilters = [currentVersionFilter, sql`${chunks.tsv} @@ ${tsQuery}`];
  if (docIdFilter) {
    ftsFilters.push(docIdFilter);
  }

  const ftsRows = await db
    .select({
      id: chunks.id,
      userId: chunks.userId,
      documentId: chunks.documentId,
      versionId: chunks.versionId,
      chunkIndex: chunks.chunkIndex,
      pageStart: chunks.pageStart,
      pageEnd: chunks.pageEnd,
      heading: chunks.heading,
      content: chunks.content,
      contentType: chunks.contentType,
      rank: rankExpr,
    })
    .from(chunks)
    .innerJoin(documentVersions, eq(chunks.versionId, documentVersions.id))
    .innerJoin(documents, eq(documentVersions.documentId, documents.id))
    .where(and(...ftsFilters))
    .orderBy(desc(rankExpr))
    .limit(FTS_LIMIT);

  // ---- Reciprocal Rank Fusion merge ----
  const rrf = new Map<string, { chunk: RetrievalChunk; rrfScore: number }>();

  const accumulate = (rows: BaseRow[]) => {
    rows.forEach((row, index) => {
      const rank = index + 1;
      const rrfScore = 1 / (RRF_K + rank);
      const existing = rrf.get(row.id);
      if (existing) {
        existing.rrfScore += rrfScore;
      } else {
        rrf.set(row.id, { chunk: toChunk(row), rrfScore });
      }
    });
  };

  accumulate(vectorRows);
  accumulate(ftsRows);

  const merged = Array.from(rrf.values())
    .sort((a, b) => b.rrfScore - a.rrfScore)
    .slice(0, FINAL_LIMIT);

  // ---- Confidence flag ----
  const bestDistance = vectorRows[0]?.distance ?? null;
  const bestSimilarity = bestDistance !== null ? 1 - bestDistance : null;
  const lowConfidence =
    bestSimilarity === null || bestSimilarity < env.RETRIEVAL_MIN_SIMILARITY;

  return { chunks: merged, lowConfidence };
}