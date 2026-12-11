import type { DocumentDto, DocumentStatus } from "@docchat/shared";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { chunks, documents, documentVersions, messages } from "../db/schema.js";
import type { NewChunkInput } from "./chunks.repo.js";
import type { DocumentVersionRow } from "./document-versions.repo.js";

export type DocumentRow = typeof documents.$inferSelect;

export interface DocumentVersionMeta {
  versionNumber: number | null;
  pageCount: number | null;
}

export function toDocumentDto(
  row: DocumentRow,
  versionMeta?: DocumentVersionMeta
): DocumentDto {
  return {
    id: row.id,
    title: row.title,
    originalFilename: row.originalFilename,
    mimeType: row.mimeType,
    status: row.status,
    errorMessage: row.errorMessage,
    currentVersionId: row.currentVersionId,
    versionNumber: versionMeta?.versionNumber ?? null,
    pageCount: versionMeta?.pageCount ?? null,
    summary: row.summary,
    keyTopics: row.keyTopics ?? null,
    suggestedQuestions: row.suggestedQuestions,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function create(
  userId: string,
  input: {
    title: string;
    originalFilename: string;
    mimeType: string;
    status?: DocumentStatus;
  }
): Promise<DocumentRow> {
  const rows = await db
    .insert(documents)
    .values({
      userId,
      title: input.title,
      originalFilename: input.originalFilename,
      mimeType: input.mimeType,
      status: input.status ?? "uploaded",
    })
    .returning();

  const created = rows[0];
  if (!created) {
    throw new Error("Failed to create document");
  }
  return created;
}

export async function list(userId: string): Promise<DocumentRow[]> {
  return db
    .select()
    .from(documents)
    .where(eq(documents.userId, userId))
    .orderBy(desc(documents.updatedAt));
}

export async function listWithVersionMeta(
  userId: string
): Promise<Array<{ document: DocumentRow; versionMeta: DocumentVersionMeta }>> {
  const rows = await db
    .select({
      document: documents,
      versionNumber: documentVersions.versionNumber,
      pageCount: documentVersions.pageCount,
    })
    .from(documents)
    .leftJoin(
      documentVersions,
      and(
        eq(documents.currentVersionId, documentVersions.id),
        eq(documentVersions.userId, userId)
      )
    )
    .where(eq(documents.userId, userId))
    .orderBy(desc(documents.updatedAt));

  return rows.map((r) => ({
    document: r.document,
    versionMeta: {
      versionNumber: r.versionNumber ?? null,
      pageCount: r.pageCount ?? null,
    },
  }));
}

export async function getById(
  userId: string,
  documentId: string
): Promise<DocumentRow | null> {
  const rows = await db
    .select()
    .from(documents)
    .where(and(eq(documents.userId, userId), eq(documents.id, documentId)))
    .limit(1);

  return rows[0] ?? null;
}

export async function getByIdWithVersionMeta(
  userId: string,
  documentId: string
): Promise<{ document: DocumentRow; versionMeta: DocumentVersionMeta } | null> {
  const rows = await db
    .select({
      document: documents,
      versionNumber: documentVersions.versionNumber,
      pageCount: documentVersions.pageCount,
    })
    .from(documents)
    .leftJoin(
      documentVersions,
      and(
        eq(documents.currentVersionId, documentVersions.id),
        eq(documentVersions.userId, userId)
      )
    )
    .where(and(eq(documents.userId, userId), eq(documents.id, documentId)))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    document: row.document,
    versionMeta: {
      versionNumber: row.versionNumber ?? null,
      pageCount: row.pageCount ?? null,
    },
  };
}

export async function findByOriginalFilename(
  userId: string,
  originalFilename: string
): Promise<DocumentRow | null> {
  const rows = await db
    .select()
    .from(documents)
    .where(
      and(
        eq(documents.userId, userId),
        eq(documents.originalFilename, originalFilename)
      )
    )
    .limit(1);

  return rows[0] ?? null;
}

export async function findByCurrentFileHash(
  userId: string,
  fileHash: string
): Promise<DocumentRow | null> {
  const rows = await db
    .select({ document: documents })
    .from(documents)
    .innerJoin(
      documentVersions,
      eq(documents.currentVersionId, documentVersions.id)
    )
    .where(
      and(
        eq(documents.userId, userId),
        eq(documentVersions.userId, userId),
        eq(documentVersions.fileHash, fileHash)
      )
    )
    .limit(1);

  return rows[0]?.document ?? null;
}

export async function createWithInitialVersion(
  userId: string,
  input: {
    title: string;
    originalFilename: string;
    mimeType: string;
    filePath: string;
    fileHash: string;
  }
): Promise<{ document: DocumentRow; version: DocumentVersionRow }> {
  return db.transaction(async (tx) => {
    const docRows = await tx
      .insert(documents)
      .values({
        userId,
        title: input.title,
        originalFilename: input.originalFilename,
        mimeType: input.mimeType,
        status: "processing",
      })
      .returning();

    const doc = docRows[0];
    if (!doc) {
      throw new Error("Failed to create document");
    }

    const versionRows = await tx
      .insert(documentVersions)
      .values({
        userId,
        documentId: doc.id,
        versionNumber: 1,
        filePath: input.filePath,
        fileHash: input.fileHash,
      })
      .returning();

    const version = versionRows[0];
    if (!version) {
      throw new Error("Failed to create initial document version");
    }

    const updatedDocRows = await tx
      .update(documents)
      .set({
        currentVersionId: version.id,
        updatedAt: new Date(),
      })
      .where(and(eq(documents.userId, userId), eq(documents.id, doc.id)))
      .returning();

    const updatedDoc = updatedDocRows[0];
    if (!updatedDoc) {
      throw new Error("Failed to link initial document version");
    }

    return { document: updatedDoc, version };
  });
}

export async function startNewVersion(
  userId: string,
  documentId: string,
  input: {
    filePath: string;
    fileHash: string;
    mimeType: string;
  }
): Promise<{ document: DocumentRow; version: DocumentVersionRow } | null> {
  return db.transaction(async (tx) => {
    const docRows = await tx
      .select()
      .from(documents)
      .where(and(eq(documents.userId, userId), eq(documents.id, documentId)))
      .limit(1);

    const existingDoc = docRows[0];
    if (!existingDoc) {
      return null;
    }

    const latestRows = await tx
      .select({ versionNumber: documentVersions.versionNumber })
      .from(documentVersions)
      .where(
        and(
          eq(documentVersions.userId, userId),
          eq(documentVersions.documentId, documentId)
        )
      )
      .orderBy(desc(documentVersions.versionNumber))
      .limit(1);

    const nextVersionNumber = (latestRows[0]?.versionNumber ?? 0) + 1;

    const versionRows = await tx
      .insert(documentVersions)
      .values({
        userId,
        documentId,
        versionNumber: nextVersionNumber,
        filePath: input.filePath,
        fileHash: input.fileHash,
      })
      .returning();

    const version = versionRows[0];
    if (!version) {
      throw new Error("Failed to create new document version");
    }

    // Keep currentVersionId pointing to the previous version until ingestion succeeds.
    const updatedDocRows = await tx
      .update(documents)
      .set({
        status: "processing",
        errorMessage: null,
        mimeType: input.mimeType,
        updatedAt: new Date(),
      })
      .where(and(eq(documents.userId, userId), eq(documents.id, documentId)))
      .returning();

    const updatedDoc = updatedDocRows[0];
    if (!updatedDoc) {
      throw new Error("Failed to update document status for new version");
    }

    return { document: updatedDoc, version };
  });
}

export async function completeVersionIngestion(
  userId: string,
  documentId: string,
  newVersionId: string,
  input: {
    pageCount: number | null;
    chunks: NewChunkInput[];
  }
): Promise<{ document: DocumentRow; removedFilePaths: string[] } | null> {
  return db.transaction(async (tx) => {
    const versionRows = await tx
      .select({ id: documentVersions.id })
      .from(documentVersions)
      .where(
        and(
          eq(documentVersions.userId, userId),
          eq(documentVersions.documentId, documentId),
          eq(documentVersions.id, newVersionId)
        )
      )
      .limit(1);

    if (!versionRows[0]) {
      return null;
    }

    const oldVersions = await tx
      .select({ filePath: documentVersions.filePath })
      .from(documentVersions)
      .where(
        and(
          eq(documentVersions.userId, userId),
          eq(documentVersions.documentId, documentId),
          ne(documentVersions.id, newVersionId)
        )
      );

    // Delete any chunks belonging to previous versions (or partial retries) for this doc.
    await tx
      .delete(chunks)
      .where(and(eq(chunks.userId, userId), eq(chunks.documentId, documentId)));

    const BATCH_SIZE = 200;
    for (let i = 0; i < input.chunks.length; i += BATCH_SIZE) {
      const batch = input.chunks.slice(i, i + BATCH_SIZE);
      await tx.insert(chunks).values(
        batch.map((item) => ({
          userId,
          documentId,
          versionId: newVersionId,
          chunkIndex: item.chunkIndex,
          pageStart: item.pageStart ?? null,
          pageEnd: item.pageEnd ?? null,
          heading: item.heading ?? null,
          content: item.content,
          contentType: item.contentType ?? "text",
          embedding: item.embedding ?? null,
        }))
      );
    }

    await tx
      .update(documentVersions)
      .set({ pageCount: input.pageCount })
      .where(
        and(
          eq(documentVersions.userId, userId),
          eq(documentVersions.id, newVersionId)
        )
      );

    const updatedDocRows = await tx
      .update(documents)
      .set({
        currentVersionId: newVersionId,
        status: "ready",
        errorMessage: null,
        updatedAt: new Date(),
      })
      .where(and(eq(documents.userId, userId), eq(documents.id, documentId)))
      .returning();

    const updatedDoc = updatedDocRows[0];
    if (!updatedDoc) {
      return null;
    }

    return {
      document: updatedDoc,
      removedFilePaths: oldVersions.map((v) => v.filePath),
    };
  });
}

export async function updateStatus(
  userId: string,
  documentId: string,
  input: { status: DocumentStatus; errorMessage?: string | null }
): Promise<DocumentRow | null> {
  const rows = await db
    .update(documents)
    .set({
      status: input.status,
      errorMessage: input.errorMessage ?? null,
      updatedAt: new Date(),
    })
    .where(and(eq(documents.userId, userId), eq(documents.id, documentId)))
    .returning();

  return rows[0] ?? null;
}

export async function setCurrentVersion(
  userId: string,
  documentId: string,
  versionId: string
): Promise<DocumentRow | null> {
  const versionRows = await db
    .select({ id: documentVersions.id })
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.userId, userId),
        eq(documentVersions.documentId, documentId),
        eq(documentVersions.id, versionId)
      )
    )
    .limit(1);

  if (!versionRows[0]) {
    return null;
  }

  const rows = await db
    .update(documents)
    .set({
      currentVersionId: versionId,
      updatedAt: new Date(),
    })
    .where(and(eq(documents.userId, userId), eq(documents.id, documentId)))
    .returning();

  return rows[0] ?? null;
}

export async function updateInsights(
  userId: string,
  documentId: string,
  input: {
    summary: string | null;
    keyTopics: string[] | null;
    suggestedQuestions: string[] | null;
  }
): Promise<DocumentRow | null> {
  const rows = await db
    .update(documents)
    .set({
      summary: input.summary,
      keyTopics: input.keyTopics,
      suggestedQuestions: input.suggestedQuestions,
      updatedAt: new Date(),
    })
    .where(and(eq(documents.userId, userId), eq(documents.id, documentId)))
    .returning();

  return rows[0] ?? null;
}

export async function deleteById(
  userId: string,
  documentId: string
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(documents)
      .where(and(eq(documents.userId, userId), eq(documents.id, documentId)))
      .returning({ id: documents.id });

    if (deleted.length === 0) {
      return false;
    }

    // Hard-delete cited snippets referencing this document for this user.
    const msgRows = await tx
      .select({ id: messages.id, citations: messages.citations })
      .from(messages)
      .where(
        and(eq(messages.userId, userId), sql`${messages.citations} IS NOT NULL`)
      );

    for (const msg of msgRows) {
      if (!msg.citations || msg.citations.length === 0) continue;
      const filtered = msg.citations.filter(
        (c) => c.documentId !== documentId
      );
      if (filtered.length !== msg.citations.length) {
        await tx
          .update(messages)
          .set({ citations: filtered.length > 0 ? filtered : null })
          .where(and(eq(messages.userId, userId), eq(messages.id, msg.id)));
      }
    }

    return true;
  });
}
