"use client";

interface CitationChipProps {
  n: number;
  onSelect: (n: number) => void;
}

export function CitationChip({ n, onSelect }: CitationChipProps) {
  return (
    <button
      type="button"
      onClick={() => onSelect(n)}
      className="inline-flex items-center rounded-md border border-emerald-500/40 bg-emerald-950/50 px-1.5 py-0.5 text-xs font-medium text-emerald-300 hover:bg-emerald-900/60 transition align-baseline mx-0.5"
    >
      [{n}]
    </button>
  );
}
