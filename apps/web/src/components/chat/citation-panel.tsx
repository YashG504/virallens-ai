"use client";

import type { MessageCitation } from "@docchat/shared";
import { useState } from "react";
import { downloadDocumentFile } from "@/lib/api";

interface CitationPanelProps {
  citation: MessageCitation;
  isOpen: boolean;
  onClose: () => void;
}

export function CitationPanel({ citation, isOpen, onClose }: CitationPanelProps) {
  const [downloading, setDownloading] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);

  async function handleOpenFile() {
    setDownloading(true);
    try {
      const blob = await downloadDocumentFile(citation.documentId);
      const url = URL.createObjectURL(blob);
      setDownloadUrl(url);
    } catch {
      // Error handled by opening inline view
    } finally {
      setDownloading(false);
    }
  }

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end">
      {/* Backdrop */}
      <button
        type="button"
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />

      {/* Panel */}
      <div className="relative w-full max-w-md bg-slate-900 border border-slate-700 rounded-t-2xl shadow-2xl p-6 mb-4 max-h-[80vh] flex flex-col">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-white">Source {citation.n}</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <span className="sr-only">Close</span>
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="space-y-3 flex-1 overflow-y-auto">
          <div>
            <p className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-1">Document</p>
            <p className="text-sm text-slate-200 truncate" title={citation.title}>
              {citation.title}
            </p>
          </div>

          {citation.page !== null && (
            <div>
              <p className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-1">Page</p>
              <p className="text-sm text-slate-200">{citation.page}</p>
            </div>
          )}

          <div>
            <p className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-1">Snippet</p>
            <p className="text-sm text-slate-300 italic">{citation.snippet}</p>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-3 pt-4 border-t border-slate-700">
          <button
            type="button"
            onClick={handleOpenFile}
            disabled={downloading}
            className="flex-1 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3 py-2 text-sm font-medium text-emerald-300 hover:bg-emerald-900/60 disabled:opacity-50 disabled:cursor-not-allowed transition"
          >
            {downloading ? "Opening..." : "Open Original File"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-medium text-slate-300 hover:bg-slate-700 transition"
          >
            Close
          </button>
        </div>
      </div>

      {downloadUrl && (
        <a href={downloadUrl} download={citation.title} className="fixed hidden">
          Download
        </a>
      )}
    </div>
  );
}