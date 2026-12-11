"use client";

import type { DocumentDto } from "@docchat/shared";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  ApiClientError,
  deleteDocument,
  downloadDocumentFile,
  getDocument,
  replaceDocumentVersion,
  retryDocument,
} from "@/lib/api";

const POLL_INTERVAL_MS = 1500;

export default function DocumentDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const documentId = params.id;
  const versionInputRef = useRef<HTMLInputElement | null>(null);

  const [doc, setDoc] = useState<DocumentDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [openingFile, setOpeningFile] = useState(false);
  const [uploadingVersion, setUploadingVersion] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const refreshDoc = useCallback(async () => {
    if (!documentId) return;
    const fetched = await getDocument(documentId);
    setDoc(fetched);
  }, [documentId]);

  useEffect(() => {
    let active = true;
    if (!documentId) return;

    void getDocument(documentId)
      .then((fetched) => {
        if (active) setDoc(fetched);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof ApiClientError
              ? err.message
              : "Failed to load document"
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [documentId]);

  const isProcessing =
    doc?.status === "processing" || doc?.status === "uploaded";

  useEffect(() => {
    if (!isProcessing) return;
    const timer = setInterval(() => {
      void refreshDoc().catch(() => {});
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isProcessing, refreshDoc]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && showDeleteModal && !deleting) {
        setShowDeleteModal(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showDeleteModal, deleting]);

  async function handleOpenFile(): Promise<void> {
    if (!doc) return;
    setOpeningFile(true);
    setError(null);
    try {
      const blob = await downloadDocumentFile(doc.id);
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err: unknown) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to open file"
      );
    } finally {
      setOpeningFile(false);
    }
  }

  async function handleVersionSelected(
    event: ChangeEvent<HTMLInputElement>
  ): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !doc) return;

    setUploadingVersion(true);
    setError(null);
    setNotice(null);
    try {
      const result = await replaceDocumentVersion(doc.id, file);
      setDoc(result.document);
      setNotice(
        result.deduplicated
          ? "Selected file matches the current version."
          : "New version uploaded and queued for processing."
      );
    } catch (err: unknown) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to upload new version"
      );
    } finally {
      setUploadingVersion(false);
    }
  }

  async function handleRetry(): Promise<void> {
    if (!doc) return;
    setRetrying(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await retryDocument(doc.id);
      setDoc(updated);
      setNotice("Retrying ingestion...");
    } catch (err: unknown) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to retry"
      );
    } finally {
      setRetrying(false);
    }
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!doc) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteDocument(doc.id);
      router.push("/app/documents");
    } catch (err: unknown) {
      setShowDeleteModal(false);
      setError(
        err instanceof ApiClientError ? err.message : "Failed to delete"
      );
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <div className="py-12 text-sm text-slate-400">Loading document...</div>
    );
  }

  if (!doc) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-rose-300">{error ?? "Document not found."}</p>
        <Link
          href="/app/documents"
          className="inline-block rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
        >
          Back to Documents
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/app/documents"
            className="text-xs font-medium text-slate-400 hover:text-slate-200 focus:outline-none focus:underline"
          >
            &larr; Back to Documents
          </Link>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white">
            {doc.title}
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            {doc.originalFilename} · {doc.mimeType}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={versionInputRef}
            type="file"
            accept=".pdf,.docx,.txt,.md,.markdown"
            className="hidden"
            onChange={(e) => {
              void handleVersionSelected(e);
            }}
          />

          {doc.status === "ready" && (
            <Link
              href={`/app/chat?documentId=${doc.id}`}
              className="cursor-pointer rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400"
            >
              Ask in Chat
            </Link>
          )}

          {doc.status === "failed" && (
            <button
              type="button"
              disabled={retrying}
              onClick={() => {
                void handleRetry();
              }}
              className="cursor-pointer rounded-lg border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-sm font-medium text-amber-300 transition hover:bg-amber-900/60 focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-50"
            >
              {retrying ? "Retrying..." : "Retry"}
            </button>
          )}

          <button
            type="button"
            disabled={openingFile}
            onClick={() => {
              void handleOpenFile();
            }}
            className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-50"
          >
            {openingFile ? "Opening..." : "Open original file"}
          </button>

          <button
            type="button"
            disabled={uploadingVersion || isProcessing}
            onClick={() => versionInputRef.current?.click()}
            className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {uploadingVersion ? "Uploading..." : "Upload new version"}
          </button>

          <button
            type="button"
            onClick={() => setShowDeleteModal(true)}
            className="cursor-pointer rounded-lg border border-rose-700/60 bg-rose-950/40 px-3 py-2 text-sm font-medium text-rose-200 transition hover:bg-rose-900/60 focus:outline-none focus:ring-2 focus:ring-rose-500"
          >
            Delete
          </button>
        </div>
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

      {isProcessing && (
        <div className="flex items-center gap-3 rounded-lg border border-amber-700/60 bg-amber-950/40 px-4 py-3 text-sm text-amber-200">
          <svg
            className="h-4 w-4 animate-spin text-amber-400"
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
          <span>
            {doc.errorMessage ?? "Processing document and generating embeddings..."}
          </span>
        </div>
      )}

      {doc.status === "failed" && doc.errorMessage && (
        <div className="rounded-lg border border-rose-800/70 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
          <span className="font-medium">Ingestion failed:</span> {doc.errorMessage}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-400">Status</p>
          <p className="mt-1 text-sm font-medium capitalize text-white">
            {doc.status}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-400">Version</p>
          <p className="mt-1 text-sm font-medium text-white">
            {doc.versionNumber !== null ? `v${doc.versionNumber}` : "—"}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-400">Page Count</p>
          <p className="mt-1 text-sm font-medium text-white">
            {doc.pageCount !== null ? doc.pageCount : "—"}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-400">Uploaded</p>
          <p className="mt-1 text-sm font-medium text-white">
            {new Date(doc.createdAt).toLocaleString()}
          </p>
        </div>
      </div>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-white">Summary</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            {doc.summary ?? "No summary available yet."}
          </p>
        </div>

        <div>
          <h2 className="text-sm font-semibold text-white">Key Topics</h2>
          {doc.keyTopics && doc.keyTopics.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {doc.keyTopics.map((topic, idx) => (
                <span
                  key={idx}
                  className="rounded-full border border-slate-700 bg-slate-800 px-3 py-1 text-xs text-slate-200"
                >
                  {topic}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-sm text-slate-400">No key topics extracted.</p>
          )}
        </div>

        <div>
          <h2 className="text-sm font-semibold text-white">
            Suggested Questions
          </h2>
          {doc.suggestedQuestions && doc.suggestedQuestions.length > 0 ? (
            <div className="mt-2 flex flex-col gap-2">
              {doc.suggestedQuestions.map((question, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={doc.status !== "ready"}
                  onClick={() =>
                    router.push(
                      `/app/chat?documentId=${encodeURIComponent(doc.id)}&q=${encodeURIComponent(question)}`
                    )
                  }
                  className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800/50 px-4 py-2.5 text-left text-sm text-slate-200 transition hover:border-emerald-500/50 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {question}
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-sm text-slate-400">
              No suggested questions available.
            </p>
          )}
        </div>
      </section>

      {showDeleteModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="detail-delete-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <h3
              id="detail-delete-title"
              className="text-lg font-semibold text-white"
            >
              Delete document?
            </h3>
            <p className="mt-2 text-sm text-slate-300">
              This will permanently delete{" "}
              <span className="font-medium text-white">{doc.title}</span>, its
              uploaded file, chunks, embeddings, and cited snippets.
            </p>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setShowDeleteModal(false)}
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
