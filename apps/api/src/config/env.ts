import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../../..");
const rootEnvPath = path.join(repoRoot, ".env");

if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://docchat:docchat@localhost:5432/docchat")
    .transform((raw) => {
      let val = raw.trim();
      if (val.startsWith("DATABASE_URL=")) {
        val = val.slice("DATABASE_URL=".length).trim();
      }
      if (val.startsWith("psql ")) {
        val = val.slice(5).trim();
      }
      if (
        (val.startsWith("'") && val.endsWith("'")) ||
        (val.startsWith('"') && val.endsWith('"'))
      ) {
        val = val.slice(1, -1).trim();
      }
      return val;
    }),
  EMBEDDING_DIM: z.coerce.number().int().min(1).max(2000).default(768),
  SESSION_COOKIE_NAME: z.string().min(1).default("docchat_session"),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),
  UPLOAD_DIR: z
    .string()
    .min(1)
    .default(path.join(repoRoot, "uploads"))
    .transform((dir) => path.resolve(repoRoot, dir)),
  GEMINI_API_KEY: z.string().default(""),
  GEMINI_GENERATION_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),
  GEMINI_EMBEDDING_MODEL: z.string().min(1).default("gemini-embedding-001"),
  RETRIEVAL_MIN_SIMILARITY: z.coerce.number().min(0).max(1).default(0.5),
});

export type Env = z.infer<typeof envSchema>;

export const env: Env = envSchema.parse(process.env);
