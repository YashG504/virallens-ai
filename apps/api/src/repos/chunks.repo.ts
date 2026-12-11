import type { ChunkContentType } from "@docchat/shared";
import {
  and,
  asc,
  cosineDistance,
  desc,
  eq,
  inArray,
  isNotNull,
  sql,
} from "drizzle-orm";
import { db } from "../db/index.js";
import { chunks, documentVersions } from "../db/schema.js";

export type ChunkRow = typeof chunks.$inferSelect;
export type ChunkWithoutEmbedding = Omit<ChunkRow, "embedding" | "tsv">;

export interface NewChunkInput {
  documentId: string;
  versionId: string;
  chunkIndex: number;
  pageStart?: number | null;
  pageEnd?: number | null;
  heading?: string | null;
  content: string;
  contentType?: ChunkContentType;
  embedding?: number[] | null;
}

export interface VectorSearchHit {
  chunk: ChunkWithoutEmbedding;
  distance: number;
}

export interface KeywordSearchHit {
  chunk: ChunkWithoutEmbedding;
  rank: number;
}

const chunkSelectColumns = {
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
};

export async function insertMany(
  userId: string,
  items: NewChunkInput[]
): Promise<ChunkWithoutEmbedding[]> {
  if (items.length === 0) {
    return [];
  }

  const firstItem = items[0];
  if (!firstItem) {
    return [];
  }

  // Verify version ownership before inserting chunks.
  const versionRows = await db
    .select({ id: documentVersions.id })
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.userId, userId),
        eq(documentVersions.documentId, firstItem.documentId),
        eq(documentVersions.id, firstItem.versionId)
      )
    )
    .limit(1);

  if (!versionRows[0]) {
    throw new Error("Document version not found for user");
  }

  const allSameVersion = items.every(
    (item) =>
      item.documentId === firstItem.documentId &&
      item.versionId === firstItem.versionId
  );
  if (!allSameVersion) {
    throw new Error("All chunks in insertMany must belong to the same version");
  }

  return db
    .insert(chunks)
    .values(
      items.map((item) => ({
        userId,
        documentId: item.documentId,
        versionId: item.versionId,
        chunkIndex: item.chunkIndex,
        pageStart: item.pageStart ?? null,
        pageEnd: item.pageEnd ?? null,
        heading: item.heading ?? null,
        content: item.content,
        contentType: item.contentType ?? "text",
        embedding: item.embedding ?? null,
      }))
    )
    .returning(chunkSelectColumns);
}

export async function listByVersion(
  userId: string,
  versionId: string
): Promise<ChunkWithoutEmbedding[]> {
  return db
    .select(chunkSelectColumns)
    .from(chunks)
    .where(and(eq(chunks.userId, userId), eq(chunks.versionId, versionId)))
    .orderBy(asc(chunks.chunkIndex));
}

export async function getByIds(
  userId: string,
  chunkIds: string[]
): Promise<ChunkWithoutEmbedding[]> {
  if (chunkIds.length === 0) {
    return [];
  }

  return db
    .select(chunkSelectColumns)
    .from(chunks)
    .where(and(eq(chunks.userId, userId), inArray(chunks.id, chunkIds)));
}

export async function deleteByDocument(
  userId: string,
  documentId: string
): Promise<number> {
  const deleted = await db
    .delete(chunks)
    .where(and(eq(chunks.userId, userId), eq(chunks.documentId, documentId)))
    .returning({ id: chunks.id });

  return deleted.length;
}

export async function deleteByVersion(
  userId: string,
  versionId: string
): Promise<number> {
  const deleted = await db
    .delete(chunks)
    .where(and(eq(chunks.userId, userId), eq(chunks.versionId, versionId)))
    .returning({ id: chunks.id });

  return deleted.length;
}

export async function searchVector(
  userId: string,
  params: {
    queryEmbedding: number[];
    limit: number;
    documentIds?: string[];
  }
): Promise<VectorSearchHit[]> {
  if (params.documentIds && params.documentIds.length === 0) {
    return [];
  }

  const distanceExpr = cosineDistance(chunks.embedding, params.queryEmbedding);
  const filters = [eq(chunks.userId, userId), isNotNull(chunks.embedding)];

  if (params.documentIds && params.documentIds.length > 0) {
    filters.push(inArray(chunks.documentId, params.documentIds));
  }

  const rows = await db
    .select({
      ...chunkSelectColumns,
      distance: sql<number>`(${distanceExpr})::float8`,
    })
    .from(chunks)
    .where(and(...filters))
    .orderBy(asc(distanceExpr))
    .limit(params.limit);

  return rows.map(({ distance, ...chunk }) => ({
    chunk,
    distance,
  }));
}

export async function searchKeyword(
  userId: string,
  params: {
    query: string;
    limit: number;
    documentIds?: string[];
  }
): Promise<KeywordSearchHit[]> {
  const trimmed = params.query.trim();
  if (!trimmed) {
    return [];
  }
  if (params.documentIds && params.documentIds.length === 0) {
    return [];
  }

  const tsQuery = sql`websearch_to_tsquery('english', ${trimmed})`;
  const rankExpr = sql<number>`ts_rank_cd(${chunks.tsv}, ${tsQuery})::float8`;
  const filters = [
    eq(chunks.userId, userId),
    sql`${chunks.tsv} @@ ${tsQuery}`,
  ];

  if (params.documentIds && params.documentIds.length > 0) {
    filters.push(inArray(chunks.documentId, params.documentIds));
  }

  const rows = await db
    .select({
      ...chunkSelectColumns,
      rank: rankExpr,
    })
    .from(chunks)
    .where(and(...filters))
    .orderBy(desc(rankExpr))
    .limit(params.limit);

  return rows.map(({ rank, ...chunk }) => ({
    chunk,
    rank,
  }));
}
