import crypto from "node:crypto";
import type { AuthUser } from "@docchat/shared";
import bcrypt from "bcryptjs";
import type { CookieOptions } from "express";
import { env } from "../config/env.js";
import type { PublicUser } from "../repos/users.repo.js";

// Valid bcrypt hash used to keep login timing consistent when an email does not exist.
const DUMMY_PASSWORD_HASH =
  "$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW";

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, env.BCRYPT_ROUNDS);
}

export async function verifyPassword(
  password: string,
  passwordHash: string | null | undefined
): Promise<boolean> {
  const targetHash = passwordHash ?? DUMMY_PASSWORD_HASH;
  const matched = await bcrypt.compare(password, targetHash);
  return Boolean(passwordHash) && matched;
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function computeSessionExpiry(now: Date = new Date()): Date {
  const ttlMs = env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
  return new Date(now.getTime() + ttlMs);
}

export function getSessionCookieOptions(expires?: Date): CookieOptions {
  const isHttpsOrigin = env.WEB_ORIGIN.startsWith("https://");
  const base: CookieOptions = {
    httpOnly: true,
    secure: isHttpsOrigin,
    sameSite: isHttpsOrigin ? "none" : "lax",
    path: "/",
  };
  if (expires) {
    base.expires = expires;
  }
  return base;
}

export function toAuthUser(user: PublicUser): AuthUser {
  return {
    id: user.id,
    email: user.email,
    createdAt: user.createdAt.toISOString(),
  };
}
