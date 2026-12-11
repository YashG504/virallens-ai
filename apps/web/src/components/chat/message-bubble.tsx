"use client";

import React from "react";
import type { MessageDto } from "@docchat/shared";

interface MessageBubbleProps {
  message: MessageDto;
}

export function MessageBubble({ message }: MessageBubbleProps) {
  const isUser = message.role === "user";
  const cls = isUser
    ? "bg-emerald-600 text-white mr-auto"
    : "bg-slate-800/50 text-slate-200 ml-auto";

  return (
    <div className={`flex flex-col gap-1 mb-4`}>
      <div className={`rounded-xl px-4 py-2.5 text-sm leading-relaxed shadow-sm ${cls}`}>
        {message.content}
      </div>
      <div className="text-[10px] text-slate-500 mt-0.5">
        {new Date(message.createdAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        })}
      </div>
    </div>
  );
}
