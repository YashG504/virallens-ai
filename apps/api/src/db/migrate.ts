import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { env } from "../config/env.js";
import { db, pool } from "./index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(__dirname, "../../drizzle");

async function syncEmbeddingDimension(): Promise<void> {
  const expectedType = `vector(${env.EMBEDDING_DIM})`;
  const typeResult = await pool.query<{ formatted_type: string }>(
    `SELECT format_type(a.atttypid, a.atttypmod) AS formatted_type
     FROM pg_attribute a
     JOIN pg_class c ON a.attrelid = c.oid
     JOIN pg_namespace n ON c.relnamespace = n.oid
     WHERE n.nspname = 'public'
       AND c.relname = 'chunks'
       AND a.attname = 'embedding'
       AND NOT a.attisdropped`
  );

  const currentType = typeResult.rows[0]?.formatted_type;
  if (!currentType || currentType === expectedType) {
    return;
  }

  const countResult = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM "public"."chunks" WHERE "embedding" IS NOT NULL`
  );
  const nonNullCount = Number(countResult.rows[0]?.count ?? "0");
  if (nonNullCount > 0) {
    throw new Error(
      `EMBEDDING_DIM mismatch: DB column is ${currentType} with ${nonNullCount} embedded chunks, cannot resize to ${expectedType}`
    );
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`DROP INDEX IF EXISTS "public"."chunks_embedding_hnsw_idx"`);
    await client.query(
      `ALTER TABLE "public"."chunks" ALTER COLUMN "embedding" TYPE vector(${env.EMBEDDING_DIM})`
    );
    await client.query(
      `CREATE INDEX "chunks_embedding_hnsw_idx" ON "public"."chunks" USING hnsw ("embedding" vector_cosine_ops)`
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function runMigrations(): Promise<void> {
  const startMs = Date.now();
  await pool.query("CREATE EXTENSION IF NOT EXISTS vector");
  await migrate(db, { migrationsFolder });
  await syncEmbeddingDimension();
  const durationMs = Date.now() - startMs;
  console.log(`Database migrations completed in ${durationMs}ms`);
}
