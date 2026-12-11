"use client";

import { useEffect, useRef } from "react";
import type { MessageCitation, MessageDto } from "@docchat/shared";
import { MessageBubble } from "./message-bubble";

interface StreamingMessageState {
  id: string;
  chatId: string;
  content: string;
  citations: MessageCitation[] | null;
}

interface ChatMessagesProps {
  messages: MessageDto[];
  streamingMessage?: StreamingMessageState | null;
  onCitationSelect: (n: number, message: MessageDto) => void;
}

export function ChatMessages({
  messages,
  streamingMessage,
  onCitationSelect,
}: ChatMessagesProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingMessage?.content]);

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-2">
      {messages.map((msg) => (
        <MessageBubble
          key={msg.id}
          message={msg}
          onCitationSelect={(n) => onCitationSelect(n, msg)}
        />
      ))}
      {streamingMessage && (
        <MessageBubble
          message={{
            id: streamingMessage.id,
            chatId: streamingMessage.chatId,
            role: "assistant",
            content: streamingMessage.content,
            citations: streamingMessage.citations,
            createdAt: new Date().toISOString(),
          }}
          streaming
        />
      )}
      <div ref={messagesEndRef} />
    </div>
  );
}
