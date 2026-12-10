import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { users } from "../db/schema.js";

export type UserRow = typeof users.$inferSelect;
export type PublicUser = Omit<UserRow, "passwordHash">;

export async function getById(userId: string): Promise<PublicUser | null> {
  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  return rows[0] ?? null;
}

export async function deleteById(userId: string): Promise<boolean> {
  const deleted = await db
    .delete(users)
    .where(eq(users.id, userId))
    .returning({ id: users.id });

  return deleted.length > 0;
}

/**
 * Auth bootstrap lookup used only during login before a userId is known.
 * Never exposes document, chunk, or chat records.
 */
export async function findByEmail(email: string): Promise<UserRow | null> {
  const normalizedEmail = email.trim().toLowerCase();
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  return rows[0] ?? null;
}

/**
 * Auth bootstrap insert used only during registration before a userId exists.
 */
export async function create(input: {
  email: string;
  passwordHash: string;
}): Promise<PublicUser> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const rows = await db
    .insert(users)
    .values({
      email: normalizedEmail,
      passwordHash: input.passwordHash,
    })
    .returning({
      id: users.id,
      email: users.email,
      createdAt: users.createdAt,
    });

  const created = rows[0];
  if (!created) {
    throw new Error("Failed to create user");
  }
  return created;
}
