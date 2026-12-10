import type {
  ChatResponse,
  ChatsListResponse,
} from "@docchat/shared";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { getAuthenticatedUserId } from "../middleware/auth.middleware.js";
import { chatsRepo } from "../repos/index.js";

const createChatSchema = z.object({
  title: z.string().trim().min(1).max(200),
});

const chatIdParamsSchema = z.object({
  id: z.string().uuid("Invalid chat id"),
});

export const chatsRouter = Router();

chatsRouter.get(
  "/",
  async (
    req: Request,
    res: Response<ChatsListResponse>,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const chats = await chatsRepo.list(userId);
      res.json({
        chats: chats.map((c) => ({
          id: c.id,
          title: c.title,
          createdAt: c.createdAt.toISOString(),
          updatedAt: c.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

chatsRouter.post(
  "/",
  async (
    req: Request,
    res: Response<
      | ChatResponse
      | { error: string; details?: Record<string, string[]> }
    >,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsed = createChatSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid request",
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const chat = await chatsRepo.create(userId, { title: parsed.data.title });
      res.status(201).json({
        chat: {
          id: chat.id,
          title: chat.title,
          createdAt: chat.createdAt.toISOString(),
          updatedAt: chat.createdAt.toISOString(),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

chatsRouter.delete(
  "/:id",
  async (
    req: Request,
    res: Response<{ ok: boolean } | { error: string }>,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsedParams = chatIdParamsSchema.safeParse(req.params);
      if (!parsedParams.success) {
        res.status(400).json({ error: "Invalid chat id" });
        return;
      }

      const deleted = await chatsRepo.deleteById(
        userId,
        parsedParams.data.id
      );
      if (!deleted) {
        res.status(404).json({ error: "Chat not found" });
        return;
      }

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);