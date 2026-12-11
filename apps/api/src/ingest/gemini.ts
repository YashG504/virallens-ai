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

export interface GeminiErrorDetails {
  status: number | null;
  code: string | null;
  message: string;
  retryAfterMs: number | null;
  isRateLimit: boolean;
}

function parseRetryAfterHeader(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }
  const seconds = Number(value.trim());
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds * 1000);
  }
  const dateMs = Date.parse(value);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
}

export function extractGeminiErrorDetails(err: unknown): GeminiErrorDetails {
  if (typeof err !== "object" || err === null) {
    return {
      status: null,
      code: null,
      message: typeof err === "string" ? err : "Unknown Gemini error",
      retryAfterMs: null,
      isRateLimit: false,
    };
  }

  const record = err as {
    status?: unknown;
    code?: unknown;
    message?: unknown;
    headers?: unknown;
    response?: { headers?: Record<string, unknown> };
  };

  let status = typeof record.status === "number" ? record.status : null;
  let code =
    typeof record.code === "string" || typeof record.code === "number"
      ? String(record.code)
      : null;
  let message =
    typeof record.message === "string" ? record.message : "Unknown Gemini error";

  // Some SDK errors embed JSON like `{"error":{"code":429,"message":"...","status":"RESOURCE_EXHAUSTED"}}`
  if (message.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(message) as {
        error?: { code?: unknown; message?: unknown; status?: unknown };
      };
      if (parsed.error) {
        if (status === null && typeof parsed.error.code === "number") {
          status = parsed.error.code;
        }
        if (typeof parsed.error.status === "string") {
          code = parsed.error.status;
        }
        if (typeof parsed.error.message === "string") {
          message = parsed.error.message;
        }
      }
    } catch {
      // Keep original message if not valid JSON.
    }
  }

  let retryAfterMs: number | null = null;
  const headers = record.headers as
    | { get?: (name: string) => string | null }
    | Record<string, unknown>
    | undefined;
  if (headers && typeof headers.get === "function") {
    retryAfterMs = parseRetryAfterHeader(headers.get("retry-after"));
  } else if (headers && typeof headers === "object") {
    const val =
      (headers as Record<string, unknown>)["retry-after"] ??
      (headers as Record<string, unknown>)["Retry-After"];
    retryAfterMs = parseRetryAfterHeader(val);
  } else if (record.response?.headers) {
    const val =
      record.response.headers["retry-after"] ??
      record.response.headers["Retry-After"];
    retryAfterMs = parseRetryAfterHeader(val);
  }

  if (retryAfterMs === null) {
    const retryMatch = /retry(?:\s+in|\s+after)?\s+(\d+(?:\.\d+)?)\s*s/i.exec(
      message
    );
    if (retryMatch?.[1]) {
      const secs = Number(retryMatch[1]);
      if (Number.isFinite(secs) && secs > 0) {
        retryAfterMs = Math.ceil(secs * 1000);
      }
    }
  }

  const lower = message.toLowerCase();
  const isRateLimit =
    status === 429 ||
    code === "RESOURCE_EXHAUSTED" ||
    lower.includes("429") ||
    lower.includes("rate limit") ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota");

  return {
    status,
    code,
    message: message.slice(0, 300),
    retryAfterMs,
    isRateLimit,
  };
}

export function isRateLimitOrTransientError(err: unknown): boolean {
  const details = extractGeminiErrorDetails(err);
  if (
    details.isRateLimit ||
    details.status === 500 ||
    details.status === 502 ||
    details.status === 503 ||
    details.status === 504
  ) {
    return true;
  }

  const lower = details.message.toLowerCase();
  return (
    lower.includes("temporarily unavailable") ||
    lower.includes("timeout") ||
    lower.includes("econnreset")
  );
}

export async function withBackoffRetry<T>(
  operation: () => Promise<T>,
  options: {
    maxRetries: number;
    baseDelayMs: number;
    onRetry?: (attempt: number, waitMs: number, details: GeminiErrorDetails) => Promise<void> | void;
  }
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err: unknown) {
      if (attempt >= options.maxRetries || !isRateLimitOrTransientError(err)) {
        throw err;
      }
      const details = extractGeminiErrorDetails(err);
      const jitterMs = Math.floor(Math.random() * 500);
      const expDelayMs = options.baseDelayMs * Math.pow(2, attempt);
      const waitMs =
        details.retryAfterMs !== null
          ? Math.min(Math.max(details.retryAfterMs, 500) + jitterMs, 60_000)
          : Math.min(expDelayMs + jitterMs, 60_000);
      attempt += 1;
      if (options.onRetry) {
        await options.onRetry(attempt, waitMs, details);
      }
      await delay(waitMs);
    }
  }
}
