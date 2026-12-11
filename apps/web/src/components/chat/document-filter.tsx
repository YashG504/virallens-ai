"use client";

import { useState } from "react";
import type { DocumentDto } from "@docchat/shared";

interface DocumentFilterProps {
  documents: DocumentDto[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}

export function DocumentFilter({ documents, selectedIds, onChange }: DocumentFilterProps) {
  const [isOpen, setIsOpen] = useState(false);
  const allSelected = documents.length > 0 && documents.every((d) => selectedIds.includes(d.id));

  function toggleAll() {
    if (allSelected) {
      onChange([]);
    } else {
      onChange(documents.map((d) => d.id));
    }
    setIsOpen(false);
  }

  function toggleDoc(id: string) {
    setIsOpen((prev) => !prev);
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((sid) => sid !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  }

  const readyDocs = documents.filter((d) => d.status === "ready");

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/50 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700 transition"
      >
        {readyDocs.length === 0
          ? "No documents"
          : selectedIds.length === 0
          ? "All documents"
          : `${selectedIds.length} document${selectedIds.length > 1 ? "s" : ""}`}
        <svg
          className={`w-3 h-3 ml-1 text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="absolute bottom-full left-0 z-40 mb-2 w-56 bg-slate-900 border border-slate-700 rounded-lg shadow-xl p-2">
          <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-700 mb-2">
            <input
              type="checkbox"
              checked={allSelected && readyDocs.length > 0}
              onChange={toggleAll}
              className="rounded text-emerald-500 focus:ring-emerald-500"
            />
            <label className="text-xs font-medium text-slate-300 cursor-pointer">Ask across all documents ({readyDocs.length})</label>
          </div>
          <div className="max-h-48 overflow-y-auto">
            {readyDocs.map((doc) => (
              <div
                key={doc.id}
                className="flex items-center gap-2 px-3 py-2 hover:bg-slate-800 rounded cursor-pointer group"
              >
                <input
                  type="checkbox"
                  checked={selectedIds.includes(doc.id)}
                  onChange={() => toggleDoc(doc.id)}
                  className="rounded text-emerald-500 focus:ring-emerald-500"
                />
                <span className="text-xs text-slate-300 truncate" title={doc.title}>
                  {doc.title}
                </span>
                {doc.status === "processing" && (
                  <span className="text-[10px] text-amber-400">processing</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}