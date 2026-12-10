import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../config/env.js";

function resolveUserUploadDir(userId: string): string {
  const baseDir = path.resolve(env.UPLOAD_DIR);
  const userDir = path.resolve(baseDir, userId);
  if (!userDir.startsWith(baseDir + path.sep)) {
    throw new Error("Invalid upload user directory");
  }
  return userDir;
}

export async function saveUserFile(
  userId: string,
  buffer: Buffer
): Promise<string> {
  const userDir = resolveUserUploadDir(userId);
  await fs.mkdir(userDir, { recursive: true });

  const fileId = crypto.randomUUID();
  const absPath = path.resolve(userDir, fileId);
  if (!absPath.startsWith(userDir + path.sep)) {
    throw new Error("Invalid upload file path");
  }

  await fs.writeFile(absPath, buffer, { flag: "wx" });
  return path.posix.join(userId, fileId);
}

export async function readStoredFile(
  userId: string,
  relativeFilePath: string
): Promise<Buffer> {
  const userDir = resolveUserUploadDir(userId);
  const absPath = path.resolve(env.UPLOAD_DIR, relativeFilePath);
  if (!absPath.startsWith(userDir + path.sep)) {
    throw new Error("Refusing to read file outside user upload directory");
  }

  return fs.readFile(absPath);
}

export async function deleteStoredFile(
  userId: string,
  relativeFilePath: string
): Promise<void> {
  const userDir = resolveUserUploadDir(userId);
  const absPath = path.resolve(env.UPLOAD_DIR, relativeFilePath);
  if (!absPath.startsWith(userDir + path.sep)) {
    throw new Error("Refusing to delete file outside user upload directory");
  }

  try {
    await fs.unlink(absPath);
  } catch (err: unknown) {
    const code = (err as { code?: unknown }).code;
    if (code !== "ENOENT") {
      throw err;
    }
  }
}
