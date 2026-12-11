"use client";

import type { DocumentDto } from "@docchat/shared";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface DocumentFilterProps {
  documents: DocumentDto[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}

export function DocumentFilter({
  documents,
  selectedIds,
  onChange,
}: DocumentFilterProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; right: number }>({
    top: 0,
    right: 0,
  });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const readyDocs = documents.filter((d) => d.status === "ready");
  const nonReadyDocs = documents.filter((d) => d.status !== "ready");
  const isAllDocuments = selectedIds.length === 0;

  useEffect(() => {
    if (!isOpen) return;

    function updatePosition() {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      setCoords({
        top: rect.bottom + 8,
        right: Math.max(16, window.innerWidth - rect.right),
      });
    }

    updatePosition();

    function handleMouseDown(e: MouseEvent) {
      const target = e.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setIsOpen(false);
        buttonRef.current?.focus();
      }
    }

    window.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);

    return () => {
      window.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen]);

  function selectAllDocuments() {
    onChange([]);
  }

  function toggleDoc(id: string) {
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((sid) => sid !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  }

  const buttonLabel =
    readyDocs.length === 0
      ? "No ready documents"
      : selectedIds.length === 0
        ? "All documents"
        : `${selectedIds.length} document${selectedIds.length === 1 ? "" : "s"}`;

  return (
    <div className="relative inline-block">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
      >
        <span>{buttonLabel}</span>
        <svg
          className={`h-3 w-3 text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M19 9l-7 7-7-7"
          />
        </svg>
      </button>

      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Filter documents"
            style={{ top: coords.top, right: coords.right }}
            className="fixed z-50 w-72 rounded-xl border border-slate-700 bg-slate-900 p-2 shadow-2xl"
          >
            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 hover:bg-slate-800">
              <input
                type="checkbox"
                checked={isAllDocuments}
                onChange={selectAllDocuments}
                className="cursor-pointer rounded text-emerald-500 focus:ring-emerald-500"
              />
              <span className="text-xs font-medium text-slate-200">
                All documents ({readyDocs.length} ready)
              </span>
            </label>

            <div className="my-1 border-t border-slate-800" />

            <div className="max-h-60 space-y-0.5 overflow-y-auto">
              {documents.length === 0 && (
                <p className="px-3 py-2 text-xs text-slate-500">
                  No documents uploaded yet.
                </p>
              )}

              {readyDocs.map((doc) => (
                <label
                  key={doc.id}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 hover:bg-slate-800"
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(doc.id)}
                    onChange={() => toggleDoc(doc.id)}
                    className="cursor-pointer rounded text-emerald-500 focus:ring-emerald-500"
                  />
                  <span
                    className="flex-1 truncate text-xs text-slate-200"
                    title={doc.title}
                  >
                    {doc.title}
                  </span>
                </label>
              ))}

              {nonReadyDocs.map((doc) => (
                <label
                  key={doc.id}
                  className="flex cursor-not-allowed items-center gap-2.5 rounded-lg px-3 py-2 opacity-50"
                >
                  <input
                    type="checkbox"
                    disabled
                    checked={false}
                    onChange={() => {}}
                    className="cursor-not-allowed rounded text-slate-600"
                  />
                  <span
                    className="flex-1 truncate text-xs text-slate-400"
                    title={doc.title}
                  >
                    {doc.title}
                  </span>
                  <span className="text-[10px] uppercase text-slate-400">
                    {doc.status}
                  </span>
                </label>
              ))}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
