import type {
  AuthResponse,
  AuthUser,
  ChatDto,
  ChatsListResponse,
  ChatResponse,
  DocumentDto,
  DocumentResponse,
  DocumentsListResponse,
  MessageCitation,
  MessageDto,
  MessagesListResponse,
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
  versionNumber: z.number().nullable(),
  pageCount: z.number().nullable(),
  summary: z.string().nullable(),
  keyTopics: z.array(z.string()).nullable(),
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

export async function retryDocument(documentId: string): Promise<DocumentDto> {
  const data: DocumentResponse = await requestJson(
    `/documents/${encodeURIComponent(documentId)}/retry`,
    documentResponseSchema,
    { method: "POST" }
  );
  return data.document;
}

export async function deleteDocument(documentId: string): Promise<void> {
  await requestJson(
    `/documents/${encodeURIComponent(documentId)}`,
    okResponseSchema,
    { method: "DELETE" }
  );
}

const chatSchema = z.object({
  id: z.string(),
  title: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const chatsListSchema = z.object({
  chats: z.array(chatSchema),
});

const chatResponseSchema = z.object({
  chat: chatSchema,
});

const messageSchema = z.object({
  id: z.string(),
  chatId: z.string(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  citations: z
    .array(
      z.object({
        n: z.number(),
        documentId: z.string(),
        versionId: z.string(),
        title: z.string(),
        page: z.number().nullable(),
        snippet: z.string(),
      })
    )
    .nullable(),
  createdAt: z.string(),
});

const messagesListSchema = z.object({
  messages: z.array(messageSchema),
});

export async function listChats(): Promise<ChatDto[]> {
  const data: ChatsListResponse = await requestJson("/chats", chatsListSchema, {
    method: "GET",
  });
  return data.chats;
}

export async function createChat(title: string): Promise<ChatDto> {
  const data: ChatResponse = await requestJson(
    "/chats",
    chatResponseSchema,
    {
      method: "POST",
      body: JSON.stringify({ title }),
    }
  );
  return data.chat;
}

export async function deleteChat(chatId: string): Promise<void> {
  await requestJson(
    `/chats/${encodeURIComponent(chatId)}`,
    z.object({ ok: z.boolean() }),
    { method: "DELETE" }
  );
}

export async function listMessages(chatId: string): Promise<MessageDto[]> {
  const data: MessagesListResponse = await requestJson(
    `/chats/${encodeURIComponent(chatId)}/messages`,
    messagesListSchema,
    { method: "GET" }
  );
  return data.messages;
}

export interface SendMessageEvent {
  type: "start" | "chunk" | "end";
  messageId?: string;
  text?: string;
  citations?: MessageCitation[];
  refused?: boolean;
}

export async function* sendMessageStream(
  chatId: string,
  content: string,
  documentIds?: string[]
): AsyncGenerator<SendMessageEvent, void, unknown> {
  const body: Record<string, unknown> = { content };
  if (documentIds && documentIds.length > 0) {
    body.documentIds = documentIds;
  }

  const response = await fetch(
    `${apiUrl}/chats/${encodeURIComponent(chatId)}/messages`,
    {
      method: "POST",
      body: JSON.stringify(body),
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      cache: "no-store",
    }
  );

  if (!response.ok) {
    const raw: unknown = await response.json().catch(() => null);
    throwApiError(response.status, raw);
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const raw: unknown = await response.json().catch(() => null);
    const jsonSchema = z.object({ message: messageSchema });
    const parsed = jsonSchema.parse(raw);
    yield {
      type: "start",
      messageId: parsed.message.id,
      refused: true,
    };
    yield {
      type: "chunk",
      text: parsed.message.content,
    };
    yield {
      type: "end",
      messageId: parsed.message.id,
      citations: parsed.message.citations ?? [],
      refused: true,
    };
    return;
  }

  if (!response.body) {
    throw new ApiClientError(response.status, "Missing response stream");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split(/\r?\n\r?\n/);
      buffer = chunks.pop() ?? "";

      for (const chunk of chunks) {
        for (const line of chunk.split(/\r?\n/)) {
          if (!line.startsWith("data: ")) continue;
          const jsonStr = line.slice(6);
          let parsed: SendMessageEvent;
          try {
            parsed = JSON.parse(jsonStr) as SendMessageEvent;
          } catch {
            continue;
          }
          yield parsed;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export async function downloadDocumentFile(
  documentId: string
): Promise<Blob> {
  const response = await fetch(
    `${apiUrl}/documents/${encodeURIComponent(documentId)}/file`,
    {
      method: "GET",
      credentials: "include",
      cache: "no-store",
    }
  );

  if (!response.ok) {
    const raw: unknown = await response.json().catch(() => null);
    throwApiError(response.status, raw);
  }

  return response.blob();
}
