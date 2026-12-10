import { and, eq, gt } from "drizzle-orm";
import { db } from "../db/index.js";
import { sessions } from "../db/schema.js";

export type SessionRow = typeof sessions.$inferSelect;

export async function create(
  userId: string,
  input: { id: string; expiresAt: Date }
): Promise<SessionRow> {
  const rows = await db
    .insert(sessions)
    .values({
      id: input.id,
      userId,
      expiresAt: input.expiresAt,
    })
    .returning();

  const created = rows[0];
  if (!created) {
    throw new Error("Failed to create session");
  }
  return created;
}

export async function listActive(
  userId: string,
  now: Date = new Date()
): Promise<SessionRow[]> {
  return db
    .select()
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now)));
}

export async function deleteById(
  userId: string,
  sessionId: string
): Promise<boolean> {
  const deleted = await db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), eq(sessions.id, sessionId)))
    .returning({ id: sessions.id });

  return deleted.length > 0;
}

export async function deleteAllForUser(userId: string): Promise<number> {
  const deleted = await db
    .delete(sessions)
    .where(eq(sessions.userId, userId))
    .returning({ id: sessions.id });

  return deleted.length;
}

/**
 * Auth middleware lookup used to resolve userId from an opaque session id/hash.
 */
export async function findValidById(
  sessionId: string,
  now: Date = new Date()
): Promise<SessionRow | null> {
  const rows = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, now)))
    .limit(1);

  return rows[0] ?? null;
}
