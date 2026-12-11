"use client";

import { useEffect, useRef, useState } from "react";
import type {
  ChatDto,
  DocumentDto,
  MessageCitation,
  MessageDto,
} from "@docchat/shared";
import { ChatMessages } from "@/components/chat/chat-messages";
import { ChatSidebar } from "@/components/chat/chat-sidebar";
import { CitationPanel } from "@/components/chat/citation-panel";
import { DocumentFilter } from "@/components/chat/document-filter";
import {
  createChat,
  listChats,
  listDocuments,
  listMessages,
  sendMessageStream,
} from "@/lib/api";

export default function ChatPage() {
  const [chats, setChats] = useState<ChatDto[]>([]);
  const [documents, setDocuments] = useState<DocumentDto[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [newMessage, setNewMessage] = useState("");
  const [streamingMessage, setStreamingMessage] = useState<{
    id: string;
    chatId: string;
    content: string;
    citations: MessageCitation[] | null;
  } | null>(null);
  const [activeCitation, setActiveCitation] = useState<MessageCitation | null>(
    null
  );
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    async function load() {
      try {
        const [chatList, docList] = await Promise.all([
          listChats(),
          listDocuments(),
        ]);
        setChats(chatList);
        setDocuments(docList);
        if (chatList[0]) {
          setActiveChatId(chatList[0].id);
        }
      } catch {
        // Error handled by API client
      }
    }
    void load();
  }, []);

  useEffect(() => {
    if (!activeChatId) {
      setMessages([]);
      return;
    }
    const currentChatId = activeChatId;
    async function loadMessages() {
      try {
        const msgList = await listMessages(currentChatId);
        setMessages(msgList);
      } catch {
        // Error handled by API client
      }
    }
    void loadMessages();
  }, [activeChatId]);

  async function handleNewChat() {
    try {
      const chat = await createChat("New chat");
      setChats((prev) => [chat, ...prev]);
      setActiveChatId(chat.id);
      setMessages([]);
    } catch {
      // Error handled by API client
    }
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    const content = newMessage.trim();
    if (!content || !activeChatId || sending) return;

    const targetChatId = activeChatId;
    setNewMessage("");
    setSending(true);

    const optimisticMessage: MessageDto = {
      id: `temp-user-${Date.now()}`,
      chatId: targetChatId,
      role: "user",
      content,
      citations: null,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticMessage]);

    try {
      const stream = sendMessageStream(
        targetChatId,
        content,
        selectedDocIds.length > 0 ? selectedDocIds : undefined
      );
      let assistantContent = "";
      let assistantId = `temp-assistant-${Date.now()}`;

      for await (const event of stream) {
        switch (event.type) {
          case "start":
            assistantId = event.messageId ?? assistantId;
            setStreamingMessage({
              id: assistantId,
              chatId: targetChatId,
              content: "",
              citations: null,
            });
            break;
          case "chunk":
            assistantContent += event.text ?? "";
            setStreamingMessage({
              id: assistantId,
              chatId: targetChatId,
              content: assistantContent,
              citations: null,
            });
            break;
          case "end": {
            const fullMessage: MessageDto = {
              id: event.messageId ?? assistantId,
              chatId: targetChatId,
              role: "assistant",
              content: assistantContent,
              citations:
                event.citations && event.citations.length > 0
                  ? event.citations
                  : null,
              createdAt: new Date().toISOString(),
            };
            setStreamingMessage(null);
            setMessages((prev) => [...prev, fullMessage]);
            break;
          }
        }
      }
    } catch {
      setStreamingMessage(null);
    } finally {
      setSending(false);
    }
  }

  const currentChat = chats.find((c) => c.id === activeChatId);

  return (
    <div className="flex h-[calc(100vh-8rem)] overflow-hidden rounded-xl border border-slate-800 bg-slate-950 text-slate-100">
      <ChatSidebar
        chats={chats}
        activeChatId={activeChatId}
        onSelect={(id) => {
          setActiveChatId(id);
          setActiveCitation(null);
        }}
        onCreate={(chat) => {
          setChats((prev) => [chat, ...prev]);
          setMessages([]);
        }}
        onDelete={(id) => {
          setChats((prev) => prev.filter((c) => c.id !== id));
          if (activeChatId === id) {
            setActiveChatId(null);
            setMessages([]);
          }
        }}
      />

      <div className="flex-1 flex flex-col relative min-w-0">
        {!activeChatId ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-500">
            <p className="text-sm">Select a chat or start a new one</p>
            <button
              type="button"
              onClick={() => {
                void handleNewChat();
              }}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:bg-slate-700"
            >
              Start a new chat
            </button>
          </div>
        ) : (
          <>
            <div className="border-b border-slate-800 bg-slate-900/60 p-4">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <h1 className="text-lg font-semibold text-white truncate">
                    {currentChat?.title ?? "New Chat"}
                  </h1>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {messages.length} message{messages.length !== 1 ? "s" : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <DocumentFilter
                    documents={documents}
                    selectedIds={selectedDocIds}
                    onChange={setSelectedDocIds}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void handleNewChat();
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:bg-slate-700"
                  >
                    New chat
                  </button>
                </div>
              </div>
            </div>

            <ChatMessages
              messages={messages}
              streamingMessage={streamingMessage}
              onCitationSelect={(n, message) => {
                const found = message.citations?.find((c) => c.n === n);
                if (found) {
                  setActiveCitation(found);
                }
              }}
            />

            <form
              onSubmit={(e) => {
                void handleSendMessage(e);
              }}
              className="border-t border-slate-800 bg-slate-900 p-4"
            >
              <div className="flex gap-2">
                <input
                  ref={inputRef}
                  type="text"
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  placeholder="Ask a question..."
                  disabled={sending}
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950/50 px-4 py-3 text-sm text-slate-200 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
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
      </div>

      {activeCitation && (
        <CitationPanel
          citation={activeCitation}
          isOpen
          onClose={() => setActiveCitation(null)}
        />
      )}
    </div>
  );
}
