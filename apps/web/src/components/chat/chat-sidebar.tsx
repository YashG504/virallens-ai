"use client";

import { useState } from "react";
import type { ChatDto } from "@docchat/shared";
import { deleteChat } from "@/lib/api";

interface ChatSidebarProps {
  chats: ChatDto[];
  activeChatId: string | null;
  onSelect: (chatId: string) => void;
  onNewChat: () => void;
  onDelete: (chatId: string) => void;
}

export function ChatSidebar({
  chats,
  activeChatId,
  onSelect,
  onNewChat,
  onDelete,
}: ChatSidebarProps) {
  const [deleting, setDeleting] = useState<Set<string>>(new Set());

  async function handleDeleteChat(e: React.MouseEvent, chatId: string) {
    e.preventDefault();
    e.stopPropagation();
    setDeleting((prev) => new Set([...prev, chatId]));
    try {
      await deleteChat(chatId);
      onDelete(chatId);
    } catch {
      // Error handled
    } finally {
      setDeleting((prev) => {
        const next = new Set(prev);
        next.delete(chatId);
        return next;
      });
    }
  }

  return (
    <div className="flex w-64 shrink-0 flex-col border-r border-slate-800 bg-slate-900/50 backdrop-blur-sm">
      <div className="flex items-center justify-between border-b border-slate-800 p-4">
        <h2 className="text-sm font-semibold uppercase tracking-tight text-slate-200">
          Chats
        </h2>
        <button
          type="button"
          onClick={onNewChat}
          className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
        >
          New chat
        </button>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {chats.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-xs text-slate-500">No chats yet</p>
          </div>
        ) : (
          chats.map((chat) => (
            <div
              key={chat.id}
              className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm transition ${
                activeChatId === chat.id
                  ? "border border-emerald-500/30 bg-emerald-500/10 text-white"
                  : "bg-slate-800/30 text-slate-300 hover:bg-slate-800"
              }`}
            >
              <button
                type="button"
                onClick={() => onSelect(chat.id)}
                className="flex-1 cursor-pointer truncate px-1 py-0.5 text-left focus:outline-none focus:underline"
              >
                {chat.title}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  void handleDeleteChat(e, chat.id);
                }}
                disabled={deleting.has(chat.id)}
                className="cursor-pointer rounded p-1 text-slate-500 opacity-0 transition hover:bg-slate-700 hover:text-red-400 focus:opacity-100 focus:outline-none focus:ring-2 focus:ring-rose-500 group-hover:opacity-100 disabled:opacity-50"
                aria-label="Delete chat"
              >
                <svg
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
