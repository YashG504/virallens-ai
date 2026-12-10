import type {
  AuthResponse,
  AuthUser,
  DocumentDto,
  DocumentResponse,
  DocumentsListResponse,
  OkResponse,
} from "@docchat/shared";
import { z } from "zod";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

const authUserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  createdAt: z.string(),
});

const authResponseSchema = z.object({
  user: authUserSchema,
});

const okResponseSchema = z.object({
  ok: z.boolean(),
});

const apiErrorSchema = z.object({
  error: z.string(),
  details: z.record(z.array(z.string())).optional(),
});

const documentSchema = z.object({
  id: z.string(),
  title: z.string(),
  originalFilename: z.string(),
  mimeType: z.string(),
  status: z.enum(["uploaded", "processing", "ready", "failed"]),
  errorMessage: z.string().nullable(),
  currentVersionId: z.string().nullable(),
  summary: z.string().nullable(),
  suggestedQuestions: z.array(z.string()).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const documentsListSchema = z.object({
  documents: z.array(documentSchema),
});

const documentResponseSchema = z.object({
  document: documentSchema,
  deduplicated: z.boolean().optional(),
});

const documentConflictSchema = z.object({
  error: z.string(),
  existingDocumentId: z.string(),
});

export class ApiClientError extends Error {
  readonly status: number;
  readonly details?: Record<string, string[]>;

  constructor(
    status: number,
    message: string,
    details?: Record<string, string[]>
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.details = details;
  }
}

function throwApiError(status: number, raw: unknown): never {
  const parsedErr = apiErrorSchema.safeParse(raw);
  if (parsedErr.success) {
    throw new ApiClientError(
      status,
      parsedErr.data.error,
      parsedErr.data.details
    );
  }
  throw new ApiClientError(status, `Request failed (${status})`);
}

async function requestJson<T>(
  path: string,
  schema: z.ZodType<T>,
  init?: RequestInit
): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${apiUrl}${path}`, {
    ...init,
    headers,
    credentials: "include",
    cache: "no-store",
  });

  const raw: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throwApiError(response.status, raw);
  }

  return schema.parse(raw);
}

export async function signup(input: {
  email: string;
  password: string;
}): Promise<AuthUser> {
  const data: AuthResponse = await requestJson("/auth/signup", authResponseSchema, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.user;
}

export async function login(input: {
  email: string;
  password: string;
}): Promise<AuthUser> {
  const data: AuthResponse = await requestJson("/auth/login", authResponseSchema, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.user;
}

export async function logout(): Promise<OkResponse> {
  return requestJson("/auth/logout", okResponseSchema, {
    method: "POST",
  });
}

export async function getMe(): Promise<AuthUser | null> {
  try {
    const data: AuthResponse = await requestJson("/auth/me", authResponseSchema, {
      method: "GET",
    });
    return data.user;
  } catch (err: unknown) {
    if (err instanceof ApiClientError && err.status === 401) {
      return null;
    }
    throw err;
  }
}

export async function listDocuments(): Promise<DocumentDto[]> {
  const data: DocumentsListResponse = await requestJson(
    "/documents",
    documentsListSchema,
    { method: "GET" }
  );
  return data.documents;
}

export async function getDocument(documentId: string): Promise<DocumentDto> {
  const data: DocumentResponse = await requestJson(
    `/documents/${encodeURIComponent(documentId)}`,
    documentResponseSchema,
    { method: "GET" }
  );
  return data.document;
}

export type UploadDocumentResult =
  | { kind: "created" | "deduplicated"; document: DocumentDto }
  | { kind: "conflict"; existingDocumentId: string; message: string };

export async function uploadDocument(file: File): Promise<UploadDocumentResult> {
  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch(`${apiUrl}/documents`, {
    method: "POST",
    body: formData,
    credentials: "include",
    cache: "no-store",
  });

  const raw: unknown = await response.json().catch(() => null);

  if (response.status === 409) {
    const conflict = documentConflictSchema.safeParse(raw);
    if (conflict.success) {
      return {
        kind: "conflict",
        existingDocumentId: conflict.data.existingDocumentId,
        message: conflict.data.error,
      };
    }
  }

  if (!response.ok) {
    throwApiError(response.status, raw);
  }

  const parsed = documentResponseSchema.parse(raw);
  return {
    kind: parsed.deduplicated ? "deduplicated" : "created",
    document: parsed.document,
  };
}

export async function replaceDocumentVersion(
  documentId: string,
  file: File
): Promise<{ document: DocumentDto; deduplicated: boolean }> {
  const formData = new FormData();
  formData.append("file", file);

  const data: DocumentResponse = await requestJson(
    `/documents/${encodeURIComponent(documentId)}/versions`,
    documentResponseSchema,
    {
      method: "POST",
      body: formData,
    }
  );

  return {
    document: data.document,
    deduplicated: Boolean(data.deduplicated),
  };
}
