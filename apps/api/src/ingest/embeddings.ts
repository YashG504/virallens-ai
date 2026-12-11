import { env } from "../config/env.js";
import {
  extractGeminiErrorDetails,
  getGeminiClient,
  withBackoffRetry,
} from "./gemini.js";
import { IngestionUserError } from "./types.js";

const EMBED_BATCH_SIZE = 50;

export interface EmbedTextsOptions {
  taskType?: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";
  onStatusMessage?: (message: string) => Promise<void> | void;
}

export async function embedTexts(
  texts: string[],
  options?: EmbedTextsOptions
): Promise<number[][]> {
  if (texts.length === 0) {
    return [];
  }

  const ai = getGeminiClient();
  const vectors: number[][] = [];

  // Process strictly 1 batch at a time to respect Gemini rate limits.
  for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
    const batch = texts.slice(i, i + EMBED_BATCH_SIZE);
    const batchNumber = Math.floor(i / EMBED_BATCH_SIZE) + 1;

    let response;
    try {
      response = await withBackoffRetry(
        () =>
          ai.models.embedContent({
            model: env.GEMINI_EMBEDDING_MODEL,
            contents: batch,
            config: {
              outputDimensionality: env.EMBEDDING_DIM,
              taskType: options?.taskType ?? "RETRIEVAL_DOCUMENT",
            },
          }),
        {
          maxRetries: 4, // up to 5 total tries
          baseDelayMs: 1500,
          onRetry: async (attempt, waitMs, details) => {
            console.warn(
              `Gemini embedContent retry attempt=${attempt}/5 batch=${batchNumber} size=${batch.length} model=${env.GEMINI_EMBEDDING_MODEL} status=${details.status ?? "na"} code=${details.code ?? "na"} waitMs=${waitMs} message="${details.message}"`
            );
            if (options?.onStatusMessage && details.isRateLimit) {
              await options.onStatusMessage("Rate limit reached, retrying…");
            }
          },
        }
      );
    } catch (err: unknown) {
      if (err instanceof IngestionUserError) {
        throw err;
      }
      const details = extractGeminiErrorDetails(err);
      console.error(
        `Gemini embedContent failed batch=${batchNumber} size=${batch.length} model=${env.GEMINI_EMBEDDING_MODEL} status=${details.status ?? "na"} code=${details.code ?? "na"} message="${details.message}"`
      );
      const statusLabel = details.status ? ` (HTTP ${details.status})` : "";
      throw new IngestionUserError(
        `Embedding failed${statusLabel}: ${details.message}`
      );
    }

    const embeddings = response.embeddings ?? [];
    if (embeddings.length !== batch.length) {
      throw new IngestionUserError(
        "Embedding service returned an unexpected number of vectors."
      );
    }

    for (const item of embeddings) {
      const values = item.values;
      if (!values || values.length !== env.EMBEDDING_DIM) {
        throw new IngestionUserError(
          `Embedding dimension mismatch: expected ${env.EMBEDDING_DIM}, got ${values?.length ?? 0}.`
        );
      }
      vectors.push(values);
    }
  }

  return vectors;
}
