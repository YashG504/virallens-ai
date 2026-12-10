import type { ParsedDocument } from "../types.js";

export function parseText(buffer: Buffer): ParsedDocument {
  let text = buffer.toString("utf-8");
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  const normalized = text.replace(/\r\n?/g, "\n").trim();

  return {
    pages: [{ page: null, markdown: normalized }],
    pageCount: null,
  };
}
