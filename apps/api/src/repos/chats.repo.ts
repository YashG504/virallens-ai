import { and, desc, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { chats } from "../db/schema.js";

export type ChatRow = typeof chats.$inferSelect;

export async function create(
  userId: string,
  input: { title: string }
): Promise<ChatRow> {
  const rows = await db
    .insert(chats)
    .values({
      userId,
      title: input.title,
    })
    .returning();

  const created = rows[0];
  if (!created) {
    throw new Error("Failed to create chat");
  }
  return created;
}

export async function list(userId: string): Promise<ChatRow[]> {
  return db
    .select()
    .from(chats)
    .where(eq(chats.userId, userId))
    .orderBy(desc(chats.createdAt));
}

export async function getById(
  userId: string,
  chatId: string
): Promise<ChatRow | null> {
  const rows = await db
    .select()
    .from(chats)
    .where(and(eq(chats.userId, userId), eq(chats.id, chatId)))
    .limit(1);

  return rows[0] ?? null;
}

export async function updateTitle(
  userId: string,
  chatId: string,
  title: string
): Promise<ChatRow | null> {
  const rows = await db
    .update(chats)
    .set({ title })
    .where(and(eq(chats.userId, userId), eq(chats.id, chatId)))
    .returning();

  return rows[0] ?? null;
}

export async function deleteById(
  userId: string,
  chatId: string
): Promise<boolean> {
  const deleted = await db
    .delete(chats)
    .where(and(eq(chats.userId, userId), eq(chats.id, chatId)))
    .returning({ id: chats.id });

  return deleted.length > 0;
}
