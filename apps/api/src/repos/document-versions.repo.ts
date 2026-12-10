import { and, desc, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { documents, documentVersions } from "../db/schema.js";

export type DocumentVersionRow = typeof documentVersions.$inferSelect;

export async function create(
  userId: string,
  input: {
    documentId: string;
    versionNumber: number;
    filePath: string;
    fileHash: string;
    pageCount?: number | null;
  }
): Promise<DocumentVersionRow | null> {
  const docRows = await db
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.userId, userId), eq(documents.id, input.documentId)))
    .limit(1);

  if (!docRows[0]) {
    return null;
  }

  const rows = await db
    .insert(documentVersions)
    .values({
      userId,
      documentId: input.documentId,
      versionNumber: input.versionNumber,
      filePath: input.filePath,
      fileHash: input.fileHash,
      pageCount: input.pageCount ?? null,
    })
    .returning();

  return rows[0] ?? null;
}

export async function listByDocument(
  userId: string,
  documentId: string
): Promise<DocumentVersionRow[]> {
  return db
    .select()
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.userId, userId),
        eq(documentVersions.documentId, documentId)
      )
    )
    .orderBy(desc(documentVersions.versionNumber));
}

export async function getById(
  userId: string,
  versionId: string
): Promise<DocumentVersionRow | null> {
  const rows = await db
    .select()
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.userId, userId),
        eq(documentVersions.id, versionId)
      )
    )
    .limit(1);

  return rows[0] ?? null;
}

export async function getLatestByDocument(
  userId: string,
  documentId: string
): Promise<DocumentVersionRow | null> {
  const rows = await db
    .select()
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.userId, userId),
        eq(documentVersions.documentId, documentId)
      )
    )
    .orderBy(desc(documentVersions.versionNumber))
    .limit(1);

  return rows[0] ?? null;
}

export async function updatePageCount(
  userId: string,
  versionId: string,
  pageCount: number
): Promise<DocumentVersionRow | null> {
  const rows = await db
    .update(documentVersions)
    .set({ pageCount })
    .where(
      and(
        eq(documentVersions.userId, userId),
        eq(documentVersions.id, versionId)
      )
    )
    .returning();

  return rows[0] ?? null;
}

export async function deleteById(
  userId: string,
  versionId: string
): Promise<boolean> {
  const deleted = await db
    .delete(documentVersions)
    .where(
      and(
        eq(documentVersions.userId, userId),
        eq(documentVersions.id, versionId)
      )
    )
    .returning({ id: documentVersions.id });

  return deleted.length > 0;
}
