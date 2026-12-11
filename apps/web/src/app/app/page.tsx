"use client";

import Link from "next/link";
import { useAuth } from "@/components/app-shell";

export default function AppDashboardPage() {
  const { user } = useAuth();

  return (
    <div className="space-y-6">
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
          className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 transition hover:border-slate-700 hover:bg-slate-900"
        >
          <h2 className="text-base font-medium text-white">Documents</h2>
          <p className="mt-1 text-sm text-slate-400">
            Upload and manage PDF, DOCX, TXT, and Markdown files.
          </p>
        </Link>

        <Link
          href="/app/chat"
          className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 transition hover:border-slate-700 hover:bg-slate-900"
        >
          <h2 className="text-base font-medium text-white">Chat</h2>
          <p className="mt-1 text-sm text-slate-400">
            Ask questions with inline citations grounded in your uploaded files.
          </p>
        </Link>
      </div>
    </div>
  );
}
