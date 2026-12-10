import { getGeminiClient } from "../ingest/gemini.js";
import { env } from "../config/env.js";

const MAX_CONTEXT_MESSAGES = 6;

export interface ContextMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * Rewrites a follow-up question into a standalone question using recent
 * conversation context. Returns the original question if there's no context
 * or if rewriting fails.
 */
export async function rewriteQuestion(
  currentQuestion: string,
  context: ContextMessage[] = []
): Promise<string> {
  if (context.length === 0 || !currentQuestion.trim()) {
    return currentQuestion.trim();
  }

  const recent = context.slice(-MAX_CONTEXT_MESSAGES);
  const contextText = recent
    .map((m) => `${m.role}: ${m.content}`)
    .join("\n");

  const prompt = `You are a query-rewriting assistant. Given the conversation history below and a follow-up question, rewrite the follow-up question into a complete, standalone question that can be understood without the conversation history. Preserve all key terms, entities, and intent. Output only the rewritten question, no explanation.

Conversation history:
${contextText}

Follow-up question: ${currentQuestion}

Standalone question:`;

  try {
    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: env.GEMINI_GENERATION_MODEL,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { temperature: 0 },
    });
    const rewritten = response.text?.trim();
    if (rewritten && rewritten.length > 0) {
      return rewritten;
    }
  } catch {
    // Fall back to the original question on any error.
  }
  return currentQuestion.trim();
}