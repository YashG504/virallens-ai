"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatDto, MessageDto } from "@docchat/shared";
import { ChatSidebar } from "@/components/chat/chat-sidebar";
import { ChatMessages } from "@/components/chat/chat-messages";
import { createChat, deleteChat, listChats, listDocuments, sendMessageStream } from "@/lib/api";

interface ChatPageProps {
  chatId?: string;
}

export default function ChatPage({ chatId }: ChatPageProps) {
  const [chats, setChats] = useState<ChatDto[]>([]);
  const [documents, setDocuments] = useState<MessageDto[]>([]);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [newMessage, setNewMessage] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    async function load() {
      try {
        const [chatList] = await Promise.all([listChats()]);
        setChats(chatList);
      } catch {}
    }
    void load();
  }, []);

  useEffect(() => {
    if (!activeChatId) {
      setMessages([]);
      return;
    }
    async function loadMessages() {
      try {
        const msgList = await listMessages(activeChatId);
        setMessages(msgList);
      } catch {}
    }
    void loadMessages();
  }, [activeChatId]);

  async function handleNewChat() {
    try {
      const chat = await createChat("New chat");
      setChats((prev) => [chat, ...prev]);
      setActiveChatId(chat.id);
      setMessages([]);
    } catch {}
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    const content = newMessage.trim();
    if (!content || !activeChatId) return;

    setNewMessage("");
    setSending(true);

    const optimisticMessage: MessageDto = {
      id: `temp-${Date.now()}`,
      chatId: activeChatId,
      role: "user",
      content,
      citations: null,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticMessage]);

    try {
      const stream = sendMessageStream(activeChatId, content, []);
      let assistantContent = "";
      let assistantId = "";

      for await (const event of stream) {
        switch (event.type) {
          case "start":
            assistantId = event.messageId ?? "";
            break;
          case "chunk":
            assistantContent += event.text ?? "";
            break;
          case "end": {
            const fullMessage: MessageDto = {
              id: assistantId,
              chatId: activeChatId,
              role: "assistant",
              content: assistantContent,
              citations: null,
              createdAt: new Date().toISOString(),
            };
            setMessages((prev) => {
              const filtered = prev.filter((m) => !m.id.startsWith("temp-"));
              return [...filtered, fullMessage];
            });
            break;
          }
        }
      }
    } catch {
      // Error handled
    } finally {
      setSending(false);
    }
  }

  const currentChat = chats.find((c) => c.id === activeChatId);
  const isEmpty = !activeChatId && messages.length === 0;

  return (
    <div className="flex h-screen bg-slate-950 text-slate-100">
      <ChatSidebar
        chats={chats}
        activeChatId={activeChatId ?? null}
        onSelect={(id) => setActiveChatId(id)}
        onCreate={handleNewChat}
        onDelete={(id) => {
          setChats((prev) => prev.filter((c) => c.id !== id));
          if (activeChatId === id) {
            setActiveChatId(null);
            setMessages([]);
          }
          deleteChat(id);
        }}
      />

      <div className="flex-1 flex flex-col relative">
        {!activeChatId && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-500">
            <p className="text-sm">Select a chat or start a new one</p>
          </div>
        )}

        {activeChatId && (
          <>
            <div className="border-b border-slate-800 bg-slate-900/60 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-lg font-semibold text-white">
                    {currentChat?.title ?? "New Chat"}
                  </h1>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {messages.length} message{messages.length !== 1 ? "s" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleNewChat}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:bg-slate-700"
                >
                  New chat
                </button>
              </div>
            </div>

            <ChatMessages
              messages={messages}
              onCitationSelect={() => {}}
            />

            <form onSubmit={handleSendMessage} className="border-t border-slate-800 bg-slate-900 p-4">
              <div className="flex gap-2">
                <input
                  ref={inputRef}
                  type="text"
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  placeholder="Ask a question..."
                  disabled={sending}
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950/50 px-4 py-3 text-sm text-slate-200 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                    }
                  }}
                />
                <button
                  type="submit"
                  disabled={sending || !newMessage.trim()}
                  className="rounded-lg bg-emerald-600 px-5 py-3 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed transition"
                >
                  {sending ? "Sending..." : "Send"}
                </button>
              </div>
            </form>
          </>
        )}

        {isEmpty && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-500">
            <p className="text-sm">Select a chat or start a new one</p>
          </div>
        )}
      </div>
    </div>
  );
}
