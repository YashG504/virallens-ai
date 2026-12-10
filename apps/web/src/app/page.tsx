import Link from "next/link";
import { HealthStatus } from "@/components/health-status";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-6 py-16">
      <div className="space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-white">
              DocChat
            </h1>
            <p className="mt-2 text-sm text-slate-400">
              Grounded document chat monorepo.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:bg-slate-700"
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-emerald-500"
            >
              Sign up
            </Link>
          </div>
        </div>

        <HealthStatus />

        <div className="text-sm text-slate-400">
          Already signed in?{" "}
          <Link
            href="/app"
            className="font-medium text-emerald-400 hover:text-emerald-300"
          >
            Go to /app
          </Link>
        </div>
      </div>
    </main>
  );
}
