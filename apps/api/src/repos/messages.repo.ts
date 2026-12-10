import type { Citation, MessageRole } from "@docchat/shared";
import { and, asc, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { chats, messages } from "../db/schema.js";

export type MessageRow = typeof messages.$inferSelect;

export async function create(
  userId: string,
  input: {
    chatId: string;
    role: MessageRole;
    content: string;
    citations?: Citation[] | null;
  }
): Promise<MessageRow | null> {
  const chatRows = await db
    .select({ id: chats.id })
    .from(chats)
    .where(and(eq(chats.userId, userId), eq(chats.id, input.chatId)))
    .limit(1);

  if (!chatRows[0]) {
    return null;
  }

  const rows = await db
    .insert(messages)
    .values({
      userId,
      chatId: input.chatId,
      role: input.role,
      content: input.content,
      citations: input.citations ?? null,
    })
    .returning();

  return rows[0] ?? null;
}

export async function listByChat(
  userId: string,
  chatId: string
): Promise<MessageRow[]> {
  return db
    .select()
    .from(messages)
    .where(and(eq(messages.userId, userId), eq(messages.chatId, chatId)))
    .orderBy(asc(messages.createdAt));
}

export async function deleteByChat(
  userId: string,
  chatId: string
): Promise<number> {
  const deleted = await db
    .delete(messages)
    .where(and(eq(messages.userId, userId), eq(messages.chatId, chatId)))
    .returning({ id: messages.id });

  return deleted.length;
}
