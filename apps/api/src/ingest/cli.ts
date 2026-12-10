import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  detectAndValidateFile,
  sanitizeOriginalFilename,
} from "../services/file-validation.service.js";
import { chunkDocument } from "./chunker.js";
import { hasGeminiApiKey } from "./gemini.js";
import { parseDocument } from "./parsers/index.js";

const cliArgSchema = z.string().trim().min(1, "Usage: npm run ingest:test -- <file>");

async function main(): Promise<void> {
  const rawArg = cliArgSchema.parse(process.argv[2]);
  const baseDir = process.env.INIT_CWD ?? process.cwd();
  const targetPath = path.resolve(baseDir, rawArg);

  const buffer = await fs.readFile(targetPath);
  const filename = sanitizeOriginalFilename(path.basename(targetPath));
  const detected = detectAndValidateFile(buffer, filename);
  const title = path.parse(filename).name || filename;

  if (detected.mimeType === "application/pdf" && !hasGeminiApiKey()) {
    console.warn(
      "Note: GEMINI_API_KEY is not set; PDF parsing will use pdfjs-dist fallback."
    );
  }

  const parsed = await parseDocument(buffer, detected.mimeType);
  const chunks = chunkDocument(parsed.pages, title);

  console.log(
    JSON.stringify(
      {
        file: filename,
        mimeType: detected.mimeType,
        pageCount: parsed.pageCount,
        chunkCount: chunks.length,
      },
      null,
      2
    )
  );

  for (const chunk of chunks) {
    console.log("\n----------------------------------------");
    console.log(
      `Chunk #${chunk.chunkIndex} | type=${chunk.contentType} | tokens~${chunk.estimatedTokens} | pages=${chunk.pageStart ?? "-"}-${chunk.pageEnd ?? "-"} | heading=${chunk.heading ?? "(none)"}`
    );
    console.log("--- Embedding Prefix + Content ---");
    console.log(chunk.embeddingText);
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : "Unknown error";
  console.error(`ingest:test failed: ${message}`);
  process.exit(1);
});
