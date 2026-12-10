import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { pool } from "./db/index.js";
import { runMigrations } from "./db/migrate.js";

async function start(): Promise<void> {
  await runMigrations();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    console.log(`API listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = (): void => {
    server.close(() => {
      void pool.end().finally(() => {
        process.exit(0);
      });
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : "Unknown startup error";
  console.error("Failed to start API:", message);
  void pool.end().finally(() => {
    process.exit(1);
  });
});
