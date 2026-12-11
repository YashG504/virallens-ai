"use client";

import type { DocumentDto, DocumentStatus } from "@docchat/shared";
import { useRouter } from "next/navigation";
import {
  type ChangeEvent,
  type DragEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ApiClientError,
  deleteDocument,
  listDocuments,
  replaceDocumentVersion,
  retryDocument,
  uploadDocument,
} from "@/lib/api";

const MAX_CLIENT_BYTES = 25 * 1024 * 1024;
const POLL_INTERVAL_MS = 1500;

function StatusBadge({ status }: { status: DocumentStatus }) {
  switch (status) {
    case "processing":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-700/60 bg-amber-950/60 px-2.5 py-0.5 text-xs font-medium text-amber-300">
          <svg
            className="h-3 w-3 animate-spin text-amber-400"
            viewBox="0 0 24 24"
            fill="none"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
            />
          </svg>
          processing
        </span>
      );
    case "ready":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-700/60 bg-emerald-950/60 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          ready
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-700/60 bg-rose-950/60 px-2.5 py-0.5 text-xs font-medium text-rose-300">
          <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
          failed
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-slate-300">
          {status}
        </span>
      );
  }
}

interface PendingReplacement {
  file: File;
  existingDocumentId: string;
}

export default function DocumentsPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [documents, setDocuments] = useState<DocumentDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingReplace, setPendingReplace] =
    useState<PendingReplacement | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DocumentDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [retryingIds, setRetryingIds] = useState<Set<string>>(new Set());

  const refreshDocuments = useCallback(async () => {
    const docs = await listDocuments();
    setDocuments(docs);
  }, []);

  useEffect(() => {
    let active = true;
    void listDocuments()
      .then((docs) => {
        if (active) {
          setDocuments(docs);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load documents"
          );
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const hasProcessing = documents.some(
    (doc) => doc.status === "processing" || doc.status === "uploaded"
  );

  useEffect(() => {
    if (!hasProcessing) {
      return;
    }

    const timer = setInterval(() => {
      void refreshDocuments().catch(() => {
        // Keep polling quietly on transient errors.
      });
    }, POLL_INTERVAL_MS);

    return () => {
      clearInterval(timer);
    };
  }, [hasProcessing, refreshDocuments]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (pendingDelete && !deleting) {
          setPendingDelete(null);
        } else if (pendingReplace && !uploading) {
          setPendingReplace(null);
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [pendingDelete, deleting, pendingReplace, uploading]);

  async function handleFileSelected(file: File): Promise<void> {
    setError(null);
    setNotice(null);

    if (file.size === 0) {
      setError("Selected file is empty.");
      return;
    }
    if (file.size > MAX_CLIENT_BYTES) {
      setError("File exceeds maximum size of 25MB.");
      return;
    }

    setUploading(true);
    try {
      const result = await uploadDocument(file);
      if (result.kind === "conflict") {
        setPendingReplace({
          file,
          existingDocumentId: result.existingDocumentId,
        });
        return;
      }

      if (result.kind === "deduplicated") {
        setNotice(
          `Identical file already exists ("${result.document.originalFilename}"). Returned existing document.`
        );
      } else {
        setNotice(`Uploaded "${result.document.originalFilename}".`);
      }

      await refreshDocuments();
    } catch (err: unknown) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError("Failed to upload file.");
      }
    } finally {
      setUploading(false);
    }
  }

  async function handleConfirmReplace(): Promise<void> {
    if (!pendingReplace) {
      return;
    }

    const { file, existingDocumentId } = pendingReplace;
    setUploading(true);
    setError(null);
    setNotice(null);

    try {
      const result = await replaceDocumentVersion(existingDocumentId, file);
      setPendingReplace(null);
      setNotice(
        result.deduplicated
          ? `File matches the current version of "${result.document.originalFilename}".`
          : `Uploaded new version for "${result.document.originalFilename}".`
      );
      await refreshDocuments();
    } catch (err: unknown) {
      setPendingReplace(null);
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to upload new document version."
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleRetry(doc: DocumentDto): Promise<void> {
    setError(null);
    setNotice(null);
    setRetryingIds((prev) => new Set([...prev, doc.id]));
    try {
      await retryDocument(doc.id);
      setNotice(`Retrying ingestion for "${doc.title}"...`);
      await refreshDocuments();
    } catch (err: unknown) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to retry document."
      );
    } finally {
      setRetryingIds((prev) => {
        const next = new Set(prev);
        next.delete(doc.id);
        return next;
      });
    }
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!pendingDelete) return;
    setDeleting(true);
    setError(null);
    setNotice(null);
    const target = pendingDelete;
    try {
      await deleteDocument(target.id);
      setPendingDelete(null);
      setNotice(`Deleted "${target.title}".`);
      await refreshDocuments();
    } catch (err: unknown) {
      setPendingDelete(null);
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to delete document."
      );
    } finally {
      setDeleting(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files[0];
    if (file) {
      void handleFileSelected(file);
    }
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) {
      void handleFileSelected(file);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">
          Documents
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Upload PDF, DOCX, TXT, or Markdown files up to 25MB.
        </p>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-10 text-center transition ${
          dragActive
            ? "border-emerald-400 bg-emerald-950/20"
            : "border-slate-700 bg-slate-900/50 hover:border-slate-600"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.txt,.md,.markdown"
          className="hidden"
          onChange={handleInputChange}
        />

        <p className="text-sm font-medium text-slate-200">
          {uploading
            ? "Uploading document..."
            : "Drag and drop a document here, or choose a file"}
        </p>
        <p className="mt-1 text-xs text-slate-400">
          Allowed: PDF, DOCX, TXT, MD (max 25MB)
        </p>

        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="mt-4 cursor-pointer rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {uploading ? "Uploading..." : "Select file"}
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-800/70 bg-emerald-950/40 px-4 py-3 text-sm text-emerald-200">
          {notice}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-800/70 bg-rose-950/60 px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <h2 className="text-sm font-medium text-slate-200">
            Your Documents ({documents.length})
          </h2>
          {hasProcessing && (
            <span className="inline-flex items-center gap-1.5 text-xs text-amber-300">
              <span className="h-2 w-2 animate-ping rounded-full bg-amber-400" />
              Processing &amp; polling status...
            </span>
          )}
        </div>

        {loading ? (
          <div className="px-6 py-8 text-sm text-slate-400">
            Loading documents...
          </div>
        ) : documents.length === 0 ? (
          <div className="px-6 py-8 text-sm text-slate-400">
            No documents uploaded yet.
          </div>
        ) : (
          <ul className="divide-y divide-slate-800">
            {documents.map((doc) => (
              <li
                key={doc.id}
                role="button"
                tabIndex={0}
                onClick={() => router.push(`/app/documents/${doc.id}`)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    router.push(`/app/documents/${doc.id}`);
                  }
                }}
                className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 cursor-pointer transition hover:bg-slate-800/40 focus:bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-emerald-500/60"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-white">
                    {doc.title}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-400">
                    {doc.originalFilename} · {doc.mimeType} · Updated{" "}
                    {new Date(doc.updatedAt).toLocaleString()}
                  </p>
                  {doc.status === "processing" && (
                    <p className="mt-1 text-xs text-amber-300">
                      {doc.errorMessage ?? "Extracting text and generating embeddings..."}
                    </p>
                  )}
                  {doc.status === "failed" && doc.errorMessage && (
                    <p className="mt-1 text-xs text-rose-300">
                      {doc.errorMessage}
                    </p>
                  )}
                </div>

                <div
                  className="flex items-center gap-2"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <StatusBadge status={doc.status} />

                  {doc.status === "ready" && (
                    <button
                      type="button"
                      onClick={() => router.push(`/app/chat?documentId=${doc.id}`)}
                      className="cursor-pointer rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-2.5 py-1 text-xs font-medium text-emerald-300 transition hover:bg-emerald-900/60 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      Chat
                    </button>
                  )}

                  {doc.status === "failed" && (
                    <button
                      type="button"
                      disabled={retryingIds.has(doc.id)}
                      onClick={() => {
                        void handleRetry(doc);
                      }}
                      className="cursor-pointer rounded-lg border border-amber-500/40 bg-amber-950/40 px-2.5 py-1 text-xs font-medium text-amber-300 transition hover:bg-amber-900/60 focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {retryingIds.has(doc.id) ? "Retrying..." : "Retry"}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setPendingDelete(doc)}
                    className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:border-rose-500/50 hover:bg-rose-950/60 hover:text-rose-200 focus:outline-none focus:ring-2 focus:ring-rose-500"
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {pendingReplace && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="replace-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <h3
              id="replace-dialog-title"
              className="text-lg font-semibold text-white"
            >
              Replace existing document with new version?
            </h3>
            <p className="mt-2 text-sm text-slate-300">
              A document named{" "}
              <span className="font-medium text-white">
                {pendingReplace.file.name}
              </span>{" "}
              already exists. Uploading a new version keeps the current version
              searchable until processing completes.
            </p>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={uploading}
                onClick={() => setPendingReplace(null)}
                className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-500 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={() => {
                  void handleConfirmReplace();
                }}
                className="cursor-pointer rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 disabled:opacity-60"
              >
                {uploading ? "Replacing..." : "Replace with new version"}
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <h3
              id="delete-dialog-title"
              className="text-lg font-semibold text-white"
            >
              Delete document?
            </h3>
            <p className="mt-2 text-sm text-slate-300">
              This will permanently delete{" "}
              <span className="font-medium text-white">
                {pendingDelete.title}
              </span>
              , its uploaded file, chunks, embeddings, and cited snippets. This
              cannot be undone.
            </p>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
                className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-500 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  void handleConfirmDelete();
                }}
                className="cursor-pointer rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-400 disabled:opacity-60"
              >
                {deleting ? "Deleting..." : "Delete permanently"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
