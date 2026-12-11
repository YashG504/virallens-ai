import type { ApiErrorResponse, HealthResponse } from "@docchat/shared";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { requireAuth } from "./middleware/auth.middleware.js";
import { authRouter } from "./routes/auth.routes.js";
import { chatsRouter } from "./routes/chats.routes.js";
import { documentsRouter } from "./routes/documents.routes.js";
import { messagesRouter } from "./routes/messages.routes.js";

export function createApp(): Express {
  const app = express();

  if (env.NODE_ENV === "production") {
    app.set("trust proxy", 1);
  }

  app.use(helmet());
  app.use(
    cors({
      origin: env.WEB_ORIGIN,
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: "1mb" }));

  // Log only method, path, status, and timing (never request/response content).
  app.use((req: Request, res: Response, next: NextFunction) => {
    const startMs = Date.now();
    res.on("finish", () => {
      const durationMs = Date.now() - startMs;
      console.log(`${req.method} ${req.path} ${res.statusCode} ${durationMs}ms`);
    });
    next();
  });

  app.get("/health", (_req: Request, res: Response<HealthResponse>) => {
    res.json({ ok: true });
  });

  app.use("/auth", authRouter);

  // All routes beyond /health and /auth require a valid authenticated session.
  app.use(requireAuth);

  app.use("/documents", documentsRouter);

  app.use("/chats", chatsRouter);
  app.use("/chats", messagesRouter);

  app.use((_req: Request, res: Response<ApiErrorResponse>) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use(
    (
      err: Error,
      _req: Request,
      res: Response<ApiErrorResponse>,
      _next: NextFunction
    ) => {
      console.error("Unhandled API error:", err.name, err.message);
      if (res.headersSent) {
        return;
      }
      res.status(500).json({ error: "Internal server error" });
    }
  );

  return app;
}
