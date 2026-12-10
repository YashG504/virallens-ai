import type { ApiErrorResponse, AuthResponse, OkResponse } from "@docchat/shared";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import {
  getAuthenticatedUserId,
  requireAuth,
} from "../middleware/auth.middleware.js";
import {
  authReadRateLimiter,
  authWriteRateLimiter,
} from "../middleware/rate-limit.middleware.js";
import { sessionsRepo, usersRepo } from "../repos/index.js";
import type { PublicUser } from "../repos/users.repo.js";
import {
  computeSessionExpiry,
  generateSessionToken,
  getSessionCookieOptions,
  hashPassword,
  hashSessionToken,
  toAuthUser,
  verifyPassword,
} from "../services/auth.service.js";

const signupSchema = z.object({
  email: z.string().trim().email("Valid email is required").max(255),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(72, "Password must be at most 72 characters"),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(72),
});

const SIGNUP_GENERIC_ERROR = "Unable to create account with those credentials";
const LOGIN_GENERIC_ERROR = "Invalid email or password";

function isPgUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) {
    return false;
  }
  const code = (err as { code?: unknown }).code;
  return code === "23505";
}

async function issueSessionCookie(res: Response, userId: string): Promise<void> {
  const rawToken = generateSessionToken();
  const sessionId = hashSessionToken(rawToken);
  const expiresAt = computeSessionExpiry();

  await sessionsRepo.create(userId, { id: sessionId, expiresAt });
  res.cookie(env.SESSION_COOKIE_NAME, rawToken, getSessionCookieOptions(expiresAt));
}

export const authRouter = Router();

authRouter.post(
  "/signup",
  authWriteRateLimiter,
  async (
    req: Request,
    res: Response<AuthResponse | ApiErrorResponse>,
    next: NextFunction
  ): Promise<void> => {
    try {
      const parsed = signupSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid signup input",
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const { email, password } = parsed.data;
      const existing = await usersRepo.findByEmail(email);
      const passwordHash = await hashPassword(password);

      if (existing) {
        res.status(400).json({ error: SIGNUP_GENERIC_ERROR });
        return;
      }

      let user: PublicUser;
      try {
        user = await usersRepo.create({ email, passwordHash });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          res.status(400).json({ error: SIGNUP_GENERIC_ERROR });
          return;
        }
        throw err;
      }

      await issueSessionCookie(res, user.id);
      res.status(201).json({ user: toAuthUser(user) });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post(
  "/login",
  authWriteRateLimiter,
  async (
    req: Request,
    res: Response<AuthResponse | ApiErrorResponse>,
    next: NextFunction
  ): Promise<void> => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(401).json({ error: LOGIN_GENERIC_ERROR });
        return;
      }

      const { email, password } = parsed.data;
      const user = await usersRepo.findByEmail(email);
      const isValid = await verifyPassword(password, user?.passwordHash);

      if (!user || !isValid) {
        res.status(401).json({ error: LOGIN_GENERIC_ERROR });
        return;
      }

      await issueSessionCookie(res, user.id);
      res.json({
        user: toAuthUser({
          id: user.id,
          email: user.email,
          createdAt: user.createdAt,
        }),
      });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post(
  "/logout",
  authReadRateLimiter,
  async (
    req: Request,
    res: Response<OkResponse>,
    next: NextFunction
  ): Promise<void> => {
    try {
      const rawCookie: unknown = req.cookies?.[env.SESSION_COOKIE_NAME];
      if (typeof rawCookie === "string" && rawCookie.length > 0) {
        const sessionId = hashSessionToken(rawCookie);
        const session = await sessionsRepo.findValidById(sessionId);
        if (session) {
          await sessionsRepo.deleteById(session.userId, session.id);
        }
      }

      res.clearCookie(env.SESSION_COOKIE_NAME, getSessionCookieOptions());
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.get(
  "/me",
  authReadRateLimiter,
  requireAuth,
  async (
    req: Request,
    res: Response<AuthResponse | ApiErrorResponse>,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const user = await usersRepo.getById(userId);
      if (!user) {
        res.clearCookie(env.SESSION_COOKIE_NAME, getSessionCookieOptions());
        res.status(401).json({ error: "Unauthorized" });
        return;
      }

      res.json({ user: toAuthUser(user) });
    } catch (err) {
      next(err);
    }
  }
);
