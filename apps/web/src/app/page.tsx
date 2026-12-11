import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-16">
      <div className="space-y-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-lg">
            <h1 className="text-3xl font-semibold tracking-tight text-white">
              DocChat
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Chat with your PDF, DOCX, TXT, and Markdown documents using hybrid
              retrieval and grounded inline citations.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className="cursor-pointer rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400"
            >
              Sign up
            </Link>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
            <h2 className="text-sm font-semibold text-white">
              Upload &amp; Version
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Upload PDF, DOCX, TXT, and Markdown files up to 25MB with
              automatic parsing, chunking, and version replacement.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
            <h2 className="text-sm font-semibold text-white">
              Hybrid Retrieval
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Combines vector similarity and full-text keyword search with
              Reciprocal Rank Fusion scoped strictly to your account.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
            <h2 className="text-sm font-semibold text-white">
              Grounded Citations
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Every answer cites its exact source chunks with page numbers,
              snippets, and direct original-file access.
            </p>
          </div>
        </div>

        <div className="text-sm text-slate-400">
          Already signed in?{" "}
          <Link
            href="/app"
            className="cursor-pointer font-medium text-emerald-400 hover:text-emerald-300 focus:outline-none focus:underline"
          >
            Go to Workspace &rarr;
          </Link>
        </div>
      </div>
    </main>
  );
}
