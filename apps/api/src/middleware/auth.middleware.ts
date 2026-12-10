import type { ApiErrorResponse } from "@docchat/shared";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { sessionsRepo } from "../repos/index.js";
import {
  getSessionCookieOptions,
  hashSessionToken,
} from "../services/auth.service.js";

export async function requireAuth(
  req: Request,
  res: Response<ApiErrorResponse>,
  next: NextFunction
): Promise<void> {
  try {
    const rawCookie: unknown = req.cookies?.[env.SESSION_COOKIE_NAME];
    if (typeof rawCookie !== "string" || rawCookie.length === 0) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const sessionId = hashSessionToken(rawCookie);
    const session = await sessionsRepo.findValidById(sessionId);

    if (!session) {
      res.clearCookie(env.SESSION_COOKIE_NAME, getSessionCookieOptions());
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    req.userId = session.userId;
    req.sessionId = session.id;
    next();
  } catch (err) {
    next(err);
  }
}

export function getAuthenticatedUserId(req: Request): string {
  if (!req.userId) {
    throw new Error("Authenticated userId missing on request");
  }
  return req.userId;
}
