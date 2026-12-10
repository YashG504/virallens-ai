import { runIngestionPipeline } from "../ingest/index.js";

export async function ingestDocumentVersion(
  userId: string,
  documentId: string,
  versionId: string
): Promise<void> {
  return runIngestionPipeline(userId, documentId, versionId);
}
