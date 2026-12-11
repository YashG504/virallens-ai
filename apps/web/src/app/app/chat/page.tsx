"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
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

function ChatPageContent() {
  const searchParams = useSearchParams();
  const queryDocId = searchParams.get("documentId");
  const queryText = searchParams.get("q");
  const queryChatId = searchParams.get("chatId");

  const [chats, setChats] = useState<ChatDto[]>([]);
  const [documents, setDocuments] = useState<DocumentDto[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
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
  const initializedFromParamsRef = useRef(false);

  useEffect(() => {
    async function load() {
      try {
        const [chatList, docList] = await Promise.all([
          listChats(),
          listDocuments(),
        ]);
        setChats(chatList);
        setDocuments(docList);

        if (!initializedFromParamsRef.current) {
          initializedFromParamsRef.current = true;
          if (queryDocId) {
            setSelectedDocIds([queryDocId]);
          }
          if (queryText) {
            setNewMessage(queryText);
          }

          if (queryChatId && chatList.some((c) => c.id === queryChatId)) {
            setActiveChatId(queryChatId);
          } else if (queryDocId || queryText) {
            const freshChat = await createChat("New chat");
            setChats([freshChat, ...chatList]);
            setActiveChatId(freshChat.id);
          } else if (chatList[0]) {
            setActiveChatId(chatList[0].id);
          }
        }
      } catch {
        // Error handled by API client
      }
    }
    void load();
  }, [queryChatId, queryDocId, queryText]);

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
      setActiveCitation(null);
      inputRef.current?.focus();
    } catch {
      // Error handled by API client
    }
  }

  async function submitQuestion(rawQuestion: string) {
    const content = rawQuestion.trim();
    if (!content || sending) return;

    let targetChatId = activeChatId;
    if (!targetChatId) {
      try {
        const chat = await createChat("New chat");
        setChats((prev) => [chat, ...prev]);
        setActiveChatId(chat.id);
        targetChatId = chat.id;
      } catch {
        return;
      }
    }

    const isFirstMessage = messages.length === 0;
    if (isFirstMessage) {
      const currentTitle =
        chats.find((c) => c.id === targetChatId)?.title ?? "New chat";
      if (currentTitle.trim().toLowerCase() === "new chat") {
        const autoTitle =
          content.length > 50
            ? `${content.slice(0, 47).trimEnd()}...`
            : content;
        setChats((prev) =>
          prev.map((c) => (c.id === targetChatId ? { ...c, title: autoTitle } : c))
        );
      }
    }

    setNewMessage("");
    setChatError(null);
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
    setStreamingMessage({
      id: `temp-assistant-${Date.now()}`,
      chatId: targetChatId,
      content: "",
      citations: null,
    });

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
    } catch (err: unknown) {
      setStreamingMessage(null);
      setChatError(
        err instanceof Error
          ? err.message
          : "Failed to get response. Please try again."
      );
    } finally {
      setSending(false);
    }
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    await submitQuestion(newMessage);
  }

  const currentChat = chats.find((c) => c.id === activeChatId);
  const readyDocs = documents.filter((d) => d.status === "ready");
  const suggestedQuestions = readyDocs
    .flatMap((d) => d.suggestedQuestions ?? [])
    .slice(0, 4);

  return (
    <div className="flex h-[calc(100vh-8rem)] overflow-hidden rounded-xl border border-slate-800 bg-slate-950 text-slate-100">
      <ChatSidebar
        chats={chats}
        activeChatId={activeChatId}
        onSelect={(id) => {
          setActiveChatId(id);
          setActiveCitation(null);
        }}
        onNewChat={() => {
          void handleNewChat();
        }}
        onDelete={(id) => {
          setChats((prev) => prev.filter((c) => c.id !== id));
          if (activeChatId === id) {
            setActiveChatId(null);
            setMessages([]);
          }
        }}
      />

      <div className="relative flex min-w-0 flex-1 flex-col">
        <div className="border-b border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold text-white">
                {currentChat?.title ?? "Chat"}
              </h1>
              <p className="mt-0.5 text-xs text-slate-400">
                {activeChatId
                  ? `${messages.length} message${messages.length !== 1 ? "s" : ""}`
                  : "Ask a question to start a new chat"}
              </p>
            </div>
            <DocumentFilter
              documents={documents}
              selectedIds={selectedDocIds}
              onChange={setSelectedDocIds}
            />
          </div>
        </div>

        {messages.length === 0 && !streamingMessage ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            {readyDocs.length === 0 ? (
              <div className="max-w-md space-y-3">
                <p className="text-sm font-medium text-slate-200">
                  Upload a document first
                </p>
                <p className="text-xs text-slate-400">
                  Once a document is processed and ready, you can ask questions
                  and get cited answers here.
                </p>
                <Link
                  href="/app/documents"
                  className="inline-block cursor-pointer rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                >
                  Go to Documents
                </Link>
              </div>
            ) : (
              <div className="w-full max-w-lg space-y-5">
                <div>
                  <p className="text-sm font-medium text-slate-200">
                    Ready documents
                  </p>
                  <div className="mt-2 flex flex-wrap justify-center gap-2">
                    {readyDocs.map((doc) => (
                      <span
                        key={doc.id}
                        className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-300"
                      >
                        {doc.title}
                      </span>
                    ))}
                  </div>
                </div>

                {suggestedQuestions.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                      Suggested questions
                    </p>
                    <div className="flex flex-col gap-2">
                      {suggestedQuestions.map((question, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setNewMessage(question);
                            inputRef.current?.focus();
                          }}
                          className="cursor-pointer rounded-lg border border-slate-800 bg-slate-900/70 px-4 py-2.5 text-left text-xs text-slate-200 transition hover:border-emerald-500/50 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        >
                          {question}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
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
        )}

        {chatError && (
          <div
            role="alert"
            className="mx-4 mb-2 rounded-lg border border-rose-800/70 bg-rose-950/60 px-3 py-2 text-xs text-rose-200"
          >
            {chatError}
          </div>
        )}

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
              className="cursor-pointer rounded-lg bg-emerald-600 px-5 py-3 text-sm font-medium text-white transition hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sending ? "Sending..." : "Send"}
            </button>
          </div>
        </form>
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

export default function ChatPage() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-sm text-slate-400">
          Loading chat...
        </div>
      }
    >
      <ChatPageContent />
    </Suspense>
  );
}
