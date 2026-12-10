export interface HealthResponse {
  ok: boolean;
}

export interface ApiErrorResponse {
  error: string;
  details?: Record<string, string[]>;
}

export interface AuthUser {
  id: string;
  email: string;
  createdAt: string;
}

export interface AuthResponse {
  user: AuthUser;
}

export interface OkResponse {
  ok: boolean;
}

export type DocumentStatus = "uploaded" | "processing" | "ready" | "failed";

export type ChunkContentType = "text" | "table";

export type MessageRole = "user" | "assistant";

export interface Citation {
  chunkId: string;
  documentId: string;
  versionId: string;
  documentTitle: string;
  pageStart: number | null;
  pageEnd: number | null;
  heading: string | null;
  snippet: string;
}

export interface DocumentDto {
  id: string;
  title: string;
  originalFilename: string;
  mimeType: string;
  status: DocumentStatus;
  errorMessage: string | null;
  currentVersionId: string | null;
  summary: string | null;
  suggestedQuestions: string[] | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentsListResponse {
  documents: DocumentDto[];
}

export interface DocumentResponse {
  document: DocumentDto;
  deduplicated?: boolean;
}

export interface DocumentConflictResponse {
  error: string;
  existingDocumentId: string;
}
