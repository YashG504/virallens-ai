"use client";

import type { HealthResponse } from "@docchat/shared";
import { useCallback, useEffect, useState } from "react";
import { z } from "zod";

const healthSchema = z.object({
  ok: z.boolean(),
});

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

type HealthState =
  | { status: "loading" }
  | { status: "ok"; data: HealthResponse }
  | { status: "error"; message: string };

export function HealthStatus() {
  const [state, setState] = useState<HealthState>({ status: "loading" });

  const checkHealth = useCallback(async () => {
    setState({ status: "loading" });
    try {
      const response = await fetch(`${apiUrl}/health`, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const raw: unknown = await response.json();
      const parsed = healthSchema.parse(raw);
      setState({ status: "ok", data: parsed });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to reach API";
      setState({ status: "error", message });
    }
  }, []);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 shadow-lg">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            API Health
          </p>
          <p className="mt-1 text-sm text-slate-300">
            Endpoint: <code className="text-slate-100">{apiUrl}/health</code>
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void checkHealth();
          }}
          className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:bg-slate-700"
        >
          Recheck
        </button>
      </div>

      <div className="mt-4 flex items-center gap-2.5 text-sm">
        {state.status === "loading" && (
          <>
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-amber-400" />
            <span className="text-slate-300">Checking API health...</span>
          </>
        )}

        {state.status === "ok" && (
          <>
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
            <span className="font-medium text-emerald-300">
              Connected (ok: {String(state.data.ok)})
            </span>
          </>
        )}

        {state.status === "error" && (
          <>
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
            <span className="text-rose-300">
              Unavailable ({state.message})
            </span>
          </>
        )}
      </div>
    </div>
  );
}
