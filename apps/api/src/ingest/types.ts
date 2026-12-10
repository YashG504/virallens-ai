import type { ChunkContentType } from "@docchat/shared";

export interface ParsedPage {
  page: number | null;
  markdown: string;
}

export interface ParsedDocument {
  pages: ParsedPage[];
  pageCount: number | null;
}

export interface ChunkDraft {
  chunkIndex: number;
  pageStart: number | null;
  pageEnd: number | null;
  heading: string | null;
  content: string;
  contentType: ChunkContentType;
  estimatedTokens: number;
  embeddingText: string;
}

export class IngestionUserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IngestionUserError";
  }
}
