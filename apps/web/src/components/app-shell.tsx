"use client";

import type { AuthUser } from "@docchat/shared";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { getMe, logout } from "@/lib/api";

interface AuthContextValue {
  user: AuthUser;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside protected /app layout");
  }
  return ctx;
}

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    let active = true;

    async function verifySession(): Promise<void> {
      try {
        const currentUser = await getMe();
        if (!active) {
          return;
        }
        if (!currentUser) {
          router.replace("/login");
          return;
        }
        setUser(currentUser);
      } catch {
        if (active) {
          router.replace("/login");
        }
      } finally {
        if (active) {
          setChecking(false);
        }
      }
    }

    void verifySession();
    return () => {
      active = false;
    };
  }, [router]);

  async function handleLogout(): Promise<void> {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setUser(null);
      router.replace("/login");
    }
  }

  if (checking || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        Verifying session...
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ user }}>
      <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
        <header className="border-b border-slate-800 bg-slate-900/60">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
            <div className="flex items-center gap-6">
              <Link href="/app" className="text-base font-semibold text-white">
                DocChat
              </Link>

              <nav className="flex items-center gap-4 text-sm">
                <Link
                  href="/app"
                  className={
                    pathname === "/app"
                      ? "font-medium text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }
                >
                  Overview
                </Link>
                <Link
                  href="/app/documents"
                  className={
                    pathname.startsWith("/app/documents")
                      ? "font-medium text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }
                >
                  Documents
                </Link>
                <Link
                  href="/app/chat"
                  className={
                    pathname.startsWith("/app/chat")
                      ? "font-medium text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }
                >
                  Chat
                </Link>
              </nav>
            </div>

            <div className="flex items-center gap-4">
              <span className="text-sm text-slate-300">{user.email}</span>
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => {
                  void handleLogout();
                }}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loggingOut ? "Logging out..." : "Log out"}
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
          {children}
        </main>
      </div>
    </AuthContext.Provider>
  );
}
