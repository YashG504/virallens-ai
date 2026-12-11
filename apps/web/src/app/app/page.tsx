"use client";

import type { ChatDto, DocumentDto } from "@docchat/shared";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/app-shell";
import { listChats, listDocuments } from "@/lib/api";

export default function AppDashboardPage() {
  const { user } = useAuth();
  const [documents, setDocuments] = useState<DocumentDto[]>([]);
  const [chats, setChats] = useState<ChatDto[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void Promise.all([listDocuments(), listChats()])
      .then(([docs, chatList]) => {
        if (active) {
          setDocuments(docs);
          setChats(chatList);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const readyCount = documents.filter((d) => d.status === "ready").length;
  const processingCount = documents.filter(
    (d) => d.status === "processing" || d.status === "uploaded"
  ).length;
  const failedCount = documents.filter((d) => d.status === "failed").length;
  const recentDocuments = documents.slice(0, 5);
  const recentChats = chats.slice(0, 5);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">
          Workspace
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Signed in as <span className="text-slate-200">{user.email}</span>
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Link
          href="/app/documents"
          className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900/60 p-6 transition hover:border-emerald-500/50 hover:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
        >
          <h2 className="text-base font-medium text-white">Documents</h2>
          <p className="mt-1 text-sm text-slate-400">
            Upload and manage PDF, DOCX, TXT, and Markdown files.
          </p>
        </Link>

        <Link
          href="/app/chat"
          className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900/60 p-6 transition hover:border-emerald-500/50 hover:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
        >
          <h2 className="text-base font-medium text-white">Chat</h2>
          <p className="mt-1 text-sm text-slate-400">
            Ask questions with inline citations grounded in your uploaded files.
          </p>
        </Link>
      </div>

      <section aria-label="Workspace statistics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-400">Total Documents</p>
          <p className="mt-1 text-2xl font-semibold text-white">
            {loading ? "—" : documents.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-400">Ready</p>
          <p className="mt-1 text-2xl font-semibold text-emerald-400">
            {loading ? "—" : readyCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-400">Processing</p>
          <p className="mt-1 text-2xl font-semibold text-amber-400">
            {loading ? "—" : processingCount}
          </p>
        </div>
        <Link
          href="/app/documents"
          className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900/60 p-4 transition hover:border-rose-500/50 hover:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
        >
          <p className="text-xs text-slate-400">Failed</p>
          <div className="mt-1 flex items-baseline justify-between">
            <p className="text-2xl font-semibold text-rose-400">
              {loading ? "—" : failedCount}
            </p>
            {failedCount > 0 && (
              <span className="text-xs text-rose-300 underline">
                View &amp; retry
              </span>
            )}
          </div>
        </Link>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-400">Chats</p>
          <p className="mt-1 text-2xl font-semibold text-white">
            {loading ? "—" : chats.length}
          </p>
        </div>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-xl border border-slate-800 bg-slate-900/60">
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-white">
              Recent documents
            </h2>
            <Link
              href="/app/documents"
              className="text-xs text-emerald-400 hover:underline focus:outline-none focus:underline"
            >
              View all
            </Link>
          </div>
          {loading ? (
            <p className="px-5 py-6 text-sm text-slate-400">Loading...</p>
          ) : recentDocuments.length === 0 ? (
            <p className="px-5 py-6 text-sm text-slate-400">
              No documents uploaded yet.
            </p>
          ) : (
            <ul className="divide-y divide-slate-800">
              {recentDocuments.map((doc) => (
                <li key={doc.id}>
                  <Link
                    href={`/app/documents/${doc.id}`}
                    className="flex cursor-pointer items-center justify-between gap-3 px-5 py-3 transition hover:bg-slate-800/50 focus:bg-slate-800/60 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-emerald-500"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-200">
                        {doc.title}
                      </p>
                      <p className="truncate text-xs text-slate-400">
                        {new Date(doc.updatedAt).toLocaleString()}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs capitalize text-slate-400">
                      {doc.status}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/60">
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-white">Recent chats</h2>
            <Link
              href="/app/chat"
              className="text-xs text-emerald-400 hover:underline focus:outline-none focus:underline"
            >
              Open chat
            </Link>
          </div>
          {loading ? (
            <p className="px-5 py-6 text-sm text-slate-400">Loading...</p>
          ) : recentChats.length === 0 ? (
            <p className="px-5 py-6 text-sm text-slate-400">
              No chats started yet.
            </p>
          ) : (
            <ul className="divide-y divide-slate-800">
              {recentChats.map((chat) => (
                <li key={chat.id}>
                  <Link
                    href={`/app/chat?chatId=${encodeURIComponent(chat.id)}`}
                    className="flex cursor-pointer items-center justify-between gap-3 px-5 py-3 transition hover:bg-slate-800/50 focus:bg-slate-800/60 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-emerald-500"
                  >
                    <p className="truncate text-sm font-medium text-slate-200">
                      {chat.title}
                    </p>
                    <span className="shrink-0 text-xs text-slate-400">
                      {new Date(chat.updatedAt).toLocaleDateString()}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
