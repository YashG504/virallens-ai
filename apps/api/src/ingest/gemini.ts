import { GoogleGenAI } from "@google/genai";
import { env } from "../config/env.js";
import { IngestionUserError } from "./types.js";

let cachedClient: GoogleGenAI | null = null;

export function hasGeminiApiKey(): boolean {
  return env.GEMINI_API_KEY.trim().length > 0;
}

export function getGeminiClient(): GoogleGenAI {
  if (!hasGeminiApiKey()) {
    throw new IngestionUserError(
      "AI service is not configured (missing GEMINI_API_KEY)."
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }
  return cachedClient;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function isRateLimitOrTransientError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) {
    return false;
  }

  const record = err as { status?: unknown; code?: unknown; message?: unknown };
  const status = typeof record.status === "number" ? record.status : null;
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }

  const message =
    typeof record.message === "string" ? record.message.toLowerCase() : "";
  return (
    message.includes("429") ||
    message.includes("rate limit") ||
    message.includes("resource_exhausted") ||
    message.includes("quota") ||
    message.includes("temporarily unavailable") ||
    message.includes("timeout") ||
    message.includes("econnreset")
  );
}

export async function withBackoffRetry<T>(
  operation: () => Promise<T>,
  options: { maxRetries: number; baseDelayMs: number }
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err: unknown) {
      if (attempt >= options.maxRetries || !isRateLimitOrTransientError(err)) {
        throw err;
      }
      const jitterMs = Math.floor(Math.random() * 250);
      const waitMs = options.baseDelayMs * Math.pow(2, attempt) + jitterMs;
      attempt += 1;
      await delay(waitMs);
    }
  }
}
