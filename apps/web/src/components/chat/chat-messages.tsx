"use client";

import { useEffect, useRef, useState } from "react";
import type { MessageDto } from "@docchat/shared";
import { MessageBubble } from "./message-bubble";
import { sendMessageStream, type SendMessageEvent } from "@/lib/api";

interface ChatMessagesProps {
  messages: MessageDto[];
  onCitationSelect: (n: number) => void;
  onNewMessage: (message: MessageDto) => void;
}

export function ChatMessages({
  messages,
  onCitationSelect,
  onNewMessage,
}: ChatMessagesProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [streamingMessage, setStreamingMessage] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamCitations, setStreamCitations] = useState<MessageCitation[]>([]);
  const [streamMessageId, setStreamMessageId] = useState<string | null>(null);
  const [streamRefused, setStreamRefused] = useState(false);

  // Scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingMessage, isStreaming]);

  async function handleSend(
    content: string,
    documentIds: string[]
  ): Promise<void> {
    setIsStreaming(true);
    setStreamingMessage("");
    setStreamCitations([]);
    setStreamRefused(false);

    try {
      const stream = sendMessageStream(/* chatId */ "", content, documentIds);
      // chatId is passed from parent
      for await (const event of stream) {
        switch (event.type) {
          case "start":
            setStreamMessageId(event.messageId ?? null);
            setStreamRefused(Boolean(event.refused));
            break;
          case "chunk":
            setStreamingMessage((prev) => prev + (event.text ?? ""));
            break;
          case "end":
            setIsStreaming(false);
            if (event.messageId) {
              const fullMessage: MessageDto = {
                id: event.messageId,
                chatId: "", // filled by parent
                role: "assistant",
                content: streamingMessage,
                citations: event.citations ?? null,
                createdAt: new Date().toISOString(),
              };
              onNewMessage(fullMessage);
            }
            break;
        }
      }
    } catch {
      setIsStreaming(false);
    }
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-2">
      {messages.map((msg) => (
        <MessageBubble
          key={msg.id}
          message={msg}
          onCitationSelect={onCitationSelect}
        />
      ))}
      {isStreaming && streamMessageId && (
        <MessageBubble
          message={{
            id: streamMessageId,
            chatId: "",
            role: "assistant",
            content: streamingMessage,
            citations: streamCitations.length > 0 ? streamCitations : null,
            createdAt: new Date().toISOString(),
          }}
          onCitationSelect={onCitationSelect}
          streaming
        />
      )}
      <div ref={messagesEndRef} />
    </div>
  );
}