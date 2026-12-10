import crypto from "node:crypto";
import path from "node:path";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export interface DetectedFileType {
  mimeType:
    | "application/pdf"
    | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    | "text/plain"
    | "text/markdown";
  extension: ".pdf" | ".docx" | ".txt" | ".md";
}

export class InvalidFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidFileError";
  }
}

function isPdfMagic(buffer: Buffer): boolean {
  return (
    buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-"
  );
}

function isDocxMagic(buffer: Buffer): boolean {
  if (buffer.length < 4) {
    return false;
  }
  const isZipHeader =
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04;
  if (!isZipHeader) {
    return false;
  }
  return (
    buffer.includes("word/") && buffer.includes("[Content_Types].xml")
  );
}

function isPlainTextBuffer(buffer: Buffer): boolean {
  if (isPdfMagic(buffer)) {
    return false;
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  ) {
    return false;
  }

  for (let i = 0; i < buffer.length; i += 1) {
    const byte = buffer[i];
    if (byte === undefined) {
      continue;
    }
    // Disallow NUL bytes and non-whitespace ASCII control characters.
    if (byte === 0x00) {
      return false;
    }
    if (
      byte < 0x20 &&
      byte !== 0x09 &&
      byte !== 0x0a &&
      byte !== 0x0c &&
      byte !== 0x0d
    ) {
      return false;
    }
  }

  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    return true;
  } catch {
    return false;
  }
}

export function sanitizeOriginalFilename(rawName: string): string {
  const base = path.basename(rawName).trim();
  return base.length > 0 ? base : "untitled";
}

export function detectAndValidateFile(
  buffer: Buffer,
  originalFilename: string
): DetectedFileType {
  if (buffer.length === 0) {
    throw new InvalidFileError("Uploaded file is empty");
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new InvalidFileError("File exceeds maximum allowed size of 25MB");
  }

  const ext = path.extname(originalFilename).toLowerCase();

  if (ext === ".pdf") {
    if (!isPdfMagic(buffer)) {
      throw new InvalidFileError("File content does not match PDF signature");
    }
    return { mimeType: "application/pdf", extension: ".pdf" };
  }

  if (ext === ".docx") {
    if (!isDocxMagic(buffer)) {
      throw new InvalidFileError("File content does not match DOCX signature");
    }
    return {
      mimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      extension: ".docx",
    };
  }

  if (ext === ".txt" || ext === ".md" || ext === ".markdown") {
    if (!isPlainTextBuffer(buffer)) {
      throw new InvalidFileError(
        "File content is not valid UTF-8 text/markdown"
      );
    }
    return ext === ".txt"
      ? { mimeType: "text/plain", extension: ".txt" }
      : { mimeType: "text/markdown", extension: ".md" };
  }

  throw new InvalidFileError(
    "Unsupported file type. Allowed formats: PDF, DOCX, TXT, MD"
  );
}

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}
