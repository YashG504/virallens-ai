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
  versionNumber: number | null;
  pageCount: number | null;
  summary: string | null;
  keyTopics: string[] | null;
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

export interface ChatDto {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatsListResponse {
  chats: ChatDto[];
}

export interface ChatResponse {
  chat: ChatDto;
}

export interface CreateChatRequest {
  title: string;
}

export interface MessageDto {
  id: string;
  chatId: string;
  role: MessageRole;
  content: string;
  citations: MessageCitation[] | null;
  createdAt: string;
}

export interface MessageCitation {
  n: number;
  documentId: string;
  versionId: string;
  title: string;
  page: number | null;
  snippet: string;
}

export interface MessagesListResponse {
  messages: MessageDto[];
}

export interface MessageResponse {
  message: MessageDto;
}

export interface SendMessageRequest {
  content: string;
}

export interface SendMessageResponse {
  message: MessageDto;
}
