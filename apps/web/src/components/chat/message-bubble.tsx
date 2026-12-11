"use client";

import type { MessageDto } from "@docchat/shared";
import { CitationChip } from "./citation-chip";
import { MarkdownRenderer } from "./markdown-renderer";

interface MessageBubbleProps {
  message: MessageDto;
  onCitationSelect?: (n: number) => void;
  streaming?: boolean;
}

export function MessageBubble({
  message,
  onCitationSelect,
  streaming = false,
}: MessageBubbleProps) {
  const isUser = message.role === "user";
  const cls = isUser
    ? "bg-emerald-600 text-white ml-auto max-w-[80%]"
    : "bg-slate-800/70 text-slate-200 mr-auto max-w-[85%] border border-slate-700/60";

  const citationNumbers = message.citations
    ? new Set(message.citations.map((c) => c.n))
    : undefined;

  return (
    <div className={`flex flex-col gap-1 mb-4 ${isUser ? "items-end" : "items-start"}`}>
      <div className={`rounded-xl px-4 py-2.5 text-sm leading-relaxed shadow-sm ${cls}`}>
        {isUser ? (
          <p className="whitespace-pre-wrap">{message.content}</p>
        ) : (
          <MarkdownRenderer
            text={message.content || (streaming ? "..." : "")}
            citationNumbers={citationNumbers}
            onCitationSelect={onCitationSelect}
          />
        )}
      </div>

      {!isUser && message.citations && message.citations.length > 0 && onCitationSelect && (
        <div className="flex flex-wrap items-center gap-1 mt-1">
          {message.citations.map((c) => (
            <CitationChip key={c.n} n={c.n} onSelect={onCitationSelect} />
          ))}
        </div>
      )}

      <div className="text-[10px] text-slate-500 mt-0.5">
        {streaming
          ? "Streaming..."
          : new Date(message.createdAt).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
      </div>
    </div>
  );
}
