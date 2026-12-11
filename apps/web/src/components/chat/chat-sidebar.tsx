"use client";

import { useState } from "react";
import type { ChatDto } from "@docchat/shared";
import { createChat, deleteChat } from "@/lib/api";

interface ChatSidebarProps {
  chats: ChatDto[];
  activeChatId: string | null;
  onSelect: (chatId: string) => void;
  onCreate: () => void;
  onDelete: (chatId: string) => void;
}

export function ChatSidebar({
  chats,
  activeChatId,
  onSelect,
  onCreate,
  onDelete,
}: ChatSidebarProps) {
  const [newChatTitle, setNewChatTitle] = useState("");
  const [deleting, setDeleting] = useState<Set<string>>(new Set());

  async function handleCreateChat() {
    const title = newChatTitle.trim() || "New chat";
    try {
      const chat = await createChat(title);
      setNewChatTitle("");
      onSelect(chat.id);
      onCreate();
    } catch {
      // Error handled by API client
    }
  }

  async function handleDeleteChat(e: React.MouseEvent, chatId: string) {
    e.preventDefault();
    e.stopPropagation();
    setDeleting((prev) => new Set([...prev, chatId]));
    try {
      await deleteChat(chatId);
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
    <div className="flex flex-col h-full border-r border-slate-800 bg-slate-900/50 backdrop-blur-sm">
      <div className="p-4 border-b border-slate-800">
        <h2 className="text-sm font-semibold text-slate-200 tracking-tight uppercase letter-spacing-tighter">Chats</h2>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {chats.length === 0 ? (
          <div className="text-center py-10">
            <p className="text-xs text-slate-500">No chats yet</p>
          </div>
        ) : (
          chats.map((chat) => (
            <div
              key={chat.id}
              className="group relative"
            >
              <button
                type="button"
                onClick={() => onSelect(chat.id)}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition ${
                  activeChatId === chat.id
                    ? "bg-emerald-500/10 border border-emerald-500/30 text-white"
                    : "bg-slate-800/30 text-slate-300 hover:bg-slate-700"
                }`}
              >
                <span className="flex-1 truncate">{chat.title}</span>
                <button
                  type="button"
                  onClick={(e) => handleDeleteChat(e, chat.id)}
                  disabled={deleting.has(chat.id)}
                  className="opacity-0 group-hover:opacity-100 rounded p-1 text-slate-500 hover:bg-slate-700 hover:text-red-400 transition"
                  aria-label="Delete chat"
                >
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
              </button>
            </div>
          ))
        )}
      </div>

      <div className="p-3 border-t border-slate-800">
        <div className="relative">
          <input
            type="text"
            value={newChatTitle}
            onChange={(e) => setNewChatTitle(e.target.value)}
            placeholder="New chat title"
            className="w-full rounded-lg border border-slate-700 bg-slate-950/50 px-3 py-2 text-sm text-slate-200 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleCreateChat}
            disabled={!newChatTitle.trim()}
            className="absolute right-1 top-1 rounded-md px-2 py-1 text-xs font-medium text-slate-300 hover:text-white transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Create
          </button>
        </div>
      </div>
    </div>
  );
}