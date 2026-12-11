import type {
  ApiErrorResponse,
  Citation,
  MessageCitation,
  MessageDto,
  MessagesListResponse,
} from "@docchat/shared";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { getAuthenticatedUserId } from "../middleware/auth.middleware.js";
import { db } from "../db/index.js";
import { chats, documents, messages } from "../db/schema.js";
import { chatsRepo } from "../repos/index.js";
import { retrieve } from "../rag/retrieve.js";
import { rewriteQuestion } from "../rag/rewrite.js";
import { generateAnswer, type Source } from "../rag/generate.js";

const chatIdParamsSchema = z.object({
  chatId: z.string().uuid("Invalid chat id"),
});

const sendMessageSchema = z.object({
  content: z.string().trim().min(1).max(4000),
  documentIds: z.array(z.string().uuid("Invalid document id")).optional(),
});

const MAX_CONTEXT_MESSAGES = 6;

async function getChatOr404(
  userId: string,
  chatId: string,
  res: Response
): Promise<{ id: string; title: string } | null> {
  const rows = await db
    .select({ id: chats.id, title: chats.title })
    .from(chats)
    .where(and(eq(chats.id, chatId), eq(chats.userId, userId)))
    .limit(1);
  if (!rows[0]) {
    res.status(404).json({ error: "Chat not found" });
    return null;
  }
  return rows[0];
}

async function getDocumentTitles(
  userId: string,
  documentIds: string[]
): Promise<Map<string, string>> {
  if (documentIds.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({ id: documents.id, title: documents.title })
    .from(documents)
    .where(
      and(eq(documents.userId, userId), inArray(documents.id, documentIds))
    );
  return new Map(rows.map((r) => [r.id, r.title]));
}

function buildNotFoundMessage(
  searchedDocumentTitles: string[]
): { answer: string; citations: Source[] } {
  const docList =
    searchedDocumentTitles.length > 0
      ? `You searched: ${searchedDocumentTitles.join(", ")}.`
      : "No documents were found for this chat.";
  return {
    answer: `I couldn't find this in your documents. ${docList}`,
    citations: [],
  };
}

function sourcesToDbCitations(
  sources: Source[],
  chunkIdBySourceN: Map<number, string>
): Citation[] {
  return sources.map((s) => ({
    chunkId: chunkIdBySourceN.get(s.n) ?? "",
    documentId: s.documentId,
    versionId: s.versionId,
    documentTitle: s.title,
    pageStart: s.page,
    pageEnd: s.page,
    heading: null,
    snippet: s.snippet,
  }));
}

export const messagesRouter = Router();
messagesRouter.post(
  "/:chatId/messages",
  async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsedParams = chatIdParamsSchema.safeParse(req.params);
      if (!parsedParams.success) {
        res.status(400).json({ error: "Invalid chat id" });
        return;
      }

      const chat = await getChatOr404(userId, parsedParams.data.chatId, res);
      if (!chat) {
        return;
      }

      const parsedBody = sendMessageSchema.safeParse(req.body);
      if (!parsedBody.success) {
        res.status(400).json({
          error: "Invalid request",
          details: parsedBody.error.flatten().fieldErrors,
        });
        return;
      }

      const userContent = parsedBody.data.content;

      // Get recent context before inserting so we know if this is the first message.
      const recentRows = await db
        .select({
          id: messages.id,
          role: messages.role,
          content: messages.content,
        })
        .from(messages)
        .where(
          and(eq(messages.chatId, chat.id), eq(messages.userId, userId))
        )
        .orderBy(desc(messages.createdAt))
        .limit(MAX_CONTEXT_MESSAGES);

      // Auto-title chat from its first question if it still has the default title.
      if (
        recentRows.length === 0 &&
        chat.title.trim().toLowerCase() === "new chat"
      ) {
        const autoTitle =
          userContent.length > 50
            ? `${userContent.slice(0, 47).trimEnd()}...`
            : userContent;
        await chatsRepo.updateTitle(userId, chat.id, autoTitle).catch(() => {});
      }

      // Save user message.
      await db
        .insert(messages)
        .values({
          userId,
          chatId: chat.id,
          role: "user",
          content: userContent,
          citations: null,
        })
        .returning();

      const context = recentRows
        .slice()
        .reverse()
        .map((r) => ({ role: r.role as "user" | "assistant", content: r.content }));

      // Rewrite the question into a standalone query.
      const standaloneQuestion = await rewriteQuestion(userContent, context);
      // Retrieve chunks.
      const retrieval = await retrieve(
        userId,
        standaloneQuestion,
        { documentIds: parsedBody.data.documentIds },
        undefined
      );

      // Collect document IDs from retrieved chunks.
      const docIds = [...new Set(retrieval.chunks.map((c) => c.chunk.documentId))];
      const docTitles = await getDocumentTitles(userId, docIds);

      // Determine if we should refuse.
      if (retrieval.lowConfidence || retrieval.chunks.length === 0) {
        const searchedTitles = docIds
          .map((id) => docTitles.get(id))
          .filter((t): t is string => t !== undefined);

        const notFound = buildNotFoundMessage(searchedTitles);

        // Save assistant message.
        const assistantRows = await db
          .insert(messages)
          .values({
            userId,
            chatId: chat.id,
            role: "assistant",
            content: notFound.answer,
            citations: null,
          })
          .returning();
        const assistantMsg = assistantRows[0];

        res.status(200).json({
          message: {
            id: assistantMsg.id,
            chatId: assistantMsg.chatId,
            role: assistantMsg.role,
            content: assistantMsg.content,
            citations: assistantMsg.citations ?? null,
            createdAt: assistantMsg.createdAt.toISOString(),
          },
          searchedDocuments: searchedTitles,
        });
        return;
      }

      // Generate answer with Gemini.
      const generation = await generateAnswer(
        standaloneQuestion,
        retrieval.chunks.map((rc) => rc.chunk),
        docTitles
      );

      // Match citation numbers in answer to sources.
      const citedNums: number[] = [];
      const citationRegex = /\[(\d+)\]/g;
      let citationMatch: RegExpExecArray | null;
      while ((citationMatch = citationRegex.exec(generation.answer)) !== null) {
        citedNums.push(Number(citationMatch[1]));
      }

      const validCitations: Source[] = [];
      const validNums = new Set<number>();
      for (const n of citedNums) {
        const source = generation.citations.find((c) => c.n === n);
        if (source && !validNums.has(n)) {
          validNums.add(n);
          validCitations.push({
            n: source.n,
            documentId: source.documentId,
            versionId: source.versionId,
            title: source.title,
            page: source.page,
            snippet: source.snippet,
          });
        }
      }

      const searchedTitles = docIds
        .map((id) => docTitles.get(id))
        .filter((t): t is string => t !== undefined);

      const notFound = buildNotFoundMessage(searchedTitles);

      // Build citation-number -> chunkId map (n is 1-indexed by retrieval order).
      const chunkIdBySourceN = new Map<number, string>();
      retrieval.chunks.forEach((rc, idx) => {
        chunkIdBySourceN.set(idx + 1, rc.chunk.id);
      });

      const finalAnswer =
        generation.refused || validCitations.length === 0
          ? notFound.answer
          : generation.answer;

      const finalCitations =
        finalAnswer === generation.answer && validCitations.length > 0
          ? sourcesToDbCitations(validCitations, chunkIdBySourceN)
          : [];

      // Save assistant message.
      const assistantRows = await db
        .insert(messages)
        .values({
          userId,
          chatId: chat.id,
          role: "assistant",
          content: finalAnswer,
          citations:
            finalCitations.length > 0 ? finalCitations : null,
        })
        .returning();
      const assistantMsg = assistantRows[0];

      // Set up SSE streaming.
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");

      const sendEvent = (data: unknown): void => {
        res.write(`data: ${JSON.stringify(data)}\n\n`);
      };

      sendEvent({
        type: "start",
        messageId: assistantMsg.id,
        refused: generation.refused || finalCitations.length === 0,
      });

      // Stream the answer text in chunks.
      const chunkSize = 40;
      for (let i = 0; i < finalAnswer.length; i += chunkSize) {
        sendEvent({
          type: "chunk",
          text: finalAnswer.slice(i, i + chunkSize),
        });
        await new Promise((resolve) => setTimeout(resolve, 10));
      }

      sendEvent({
        type: "end",
        citations: validCitations,
        messageId: assistantMsg.id,
      });

      res.end();
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.get(
  "/:chatId/messages",
  async (
    req: Request,
    res: Response<MessagesListResponse | ApiErrorResponse>,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsedParams = chatIdParamsSchema.safeParse(req.params);
      if (!parsedParams.success) {
        res.status(400).json({ error: "Invalid chat id" });
        return;
      }

      // Verify chat ownership.
      const chat = await getChatOr404(userId, parsedParams.data.chatId, res);
      if (!chat) {
        return;
      }

      const rows = await db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.chatId, chat.id),
            eq(messages.userId, userId)
          )
        )
        .orderBy(asc(messages.createdAt));

      res.json({
        messages: rows.map((r): MessageDto => {
          const dbCitations: Citation[] | null = r.citations;
          const messageCitations: MessageCitation[] | null = dbCitations
            ? dbCitations.map((c, idx) => ({
                n: idx + 1,
                documentId: c.documentId,
                versionId: c.versionId,
                title: c.documentTitle,
                page: c.pageStart,
                snippet: c.snippet,
              }))
            : null;
          return {
            id: r.id,
            chatId: r.chatId,
            role: r.role,
            content: r.content,
            citations: messageCitations,
            createdAt: r.createdAt.toISOString(),
          };
        }),
      });
    } catch (err) {
      next(err);
    }
  }
);