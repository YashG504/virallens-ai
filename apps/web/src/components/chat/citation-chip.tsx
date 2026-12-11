"use client";

import { useState } from "react";

interface CitationChipProps {
  n: number;
  onSelect: (n: number) => void;
}

export function CitationChip({ n, onSelect }: CitationChipProps) {
  return (
    <button
      type="button"
      onClick={() => onSelect(n)}
      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-2 py-0.5 text-xs font-medium text-emerald-300 hover:bg-emerald-900/60 transition"
    >
      <span className="text-emerald-400">[{n}]</span>
    </button>
  );
}