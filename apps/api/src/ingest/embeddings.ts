import { env } from "../config/env.js";
import { getGeminiClient, withBackoffRetry } from "./gemini.js";
import { IngestionUserError } from "./types.js";

const EMBED_BATCH_SIZE = 50;

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) {
    return [];
  }

  const ai = getGeminiClient();
  const vectors: number[][] = [];

  for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
    const batch = texts.slice(i, i + EMBED_BATCH_SIZE);

    let response;
    try {
      response = await withBackoffRetry(
        () =>
          ai.models.embedContent({
            model: env.GEMINI_EMBEDDING_MODEL,
            contents: batch,
            config: {
              outputDimensionality: env.EMBEDDING_DIM,
              taskType: "RETRIEVAL_DOCUMENT",
            },
          }),
        { maxRetries: 4, baseDelayMs: 1000 }
      );
    } catch (err: unknown) {
      if (err instanceof IngestionUserError) {
        throw err;
      }
      throw new IngestionUserError(
        "Failed to generate embeddings with Gemini. Please check your API key or rate limits and retry."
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
