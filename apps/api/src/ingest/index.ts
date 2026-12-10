import {
  documentsRepo,
  documentVersionsRepo,
} from "../repos/index.js";
import type { NewChunkInput } from "../repos/chunks.repo.js";
import {
  deleteStoredFile,
  readStoredFile,
} from "../services/file-storage.service.js";
import { chunkDocument } from "./chunker.js";
import { embedTexts } from "./embeddings.js";
import { parseDocument } from "./parsers/index.js";
import { IngestionUserError } from "./types.js";

function toUserFriendlyError(err: unknown): string {
  if (err instanceof IngestionUserError) {
    return err.message;
  }
  return "Document processing failed. Please try uploading again.";
}

export async function runIngestionPipeline(
  userId: string,
  documentId: string,
  versionId: string
): Promise<void> {
  const startMs = Date.now();
  try {
    const [doc, version] = await Promise.all([
      documentsRepo.getById(userId, documentId),
      documentVersionsRepo.getById(userId, versionId),
    ]);

    if (!doc || !version || version.documentId !== doc.id) {
      return;
    }

    const fileBuffer = await readStoredFile(userId, version.filePath);
    const parsed = await parseDocument(fileBuffer, doc.mimeType);
    const chunkDrafts = chunkDocument(parsed.pages, doc.title);

    if (chunkDrafts.length === 0) {
      throw new IngestionUserError(
        "No extractable text was found in this document."
      );
    }

    const vectors = await embedTexts(chunkDrafts.map((c) => c.embeddingText));

    const chunkInputs: NewChunkInput[] = chunkDrafts.map((draft, idx) => ({
      documentId: doc.id,
      versionId: version.id,
      chunkIndex: draft.chunkIndex,
      pageStart: draft.pageStart,
      pageEnd: draft.pageEnd,
      heading: draft.heading,
      content: draft.content,
      contentType: draft.contentType,
      embedding: vectors[idx] ?? null,
    }));

    const completed = await documentsRepo.completeVersionIngestion(
      userId,
      doc.id,
      version.id,
      {
        pageCount: parsed.pageCount,
        chunks: chunkInputs,
      }
    );

    if (!completed) {
      return;
    }

    await Promise.all(
      completed.removedFilePaths.map((oldPath) =>
        deleteStoredFile(userId, oldPath)
      )
    );

    const durationMs = Date.now() - startMs;
    console.log(
      `Ingested document=${doc.id} version=${version.id} pages=${parsed.pageCount ?? "na"} chunks=${chunkInputs.length} removedOldFiles=${completed.removedFilePaths.length} duration=${durationMs}ms`
    );
  } catch (err: unknown) {
    const userMessage = toUserFriendlyError(err);
    console.error(
      `Ingestion failed document=${documentId} version=${versionId} error=${err instanceof Error ? err.name : "Error"}`
    );

    await documentsRepo
      .updateStatus(userId, documentId, {
        status: "failed",
        errorMessage: userMessage,
      })
      .catch(() => {
        // Ignore secondary failure if document was deleted concurrently.
      });
  }
}
