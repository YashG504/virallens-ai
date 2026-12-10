import { IngestionUserError, type ParsedDocument } from "../types.js";
import { parseDocx } from "./docx.parser.js";
import { parsePdf } from "./pdf.parser.js";
import { parseText } from "./text.parser.js";

export async function parseDocument(
  buffer: Buffer,
  mimeType: string
): Promise<ParsedDocument> {
  switch (mimeType) {
    case "application/pdf":
      return parsePdf(buffer);
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return parseDocx(buffer);
    case "text/plain":
    case "text/markdown":
      return parseText(buffer);
    default:
      throw new IngestionUserError("Unsupported document format.");
  }
}
