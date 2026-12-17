"use client";

// Keeps the open page up to date with changes by other processes, e.g. the
// MCP server (SPEC §6.7, AC-U15): refreshes the server-rendered data on
// focus, when the page becomes visible and every 10 seconds while visible.
// Client state, scroll position and focus are left alone.

import { useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useTransition,
} from "react";
import {
  type AutoRefresh,
  createAutoRefresh,
} from "../../src/web/auto-refresh";

/** Asks for the page's headers only; any answer means the server is running. */
async function serverAnswers(): Promise<boolean> {
  try {
    await fetch("/", {
      method: "HEAD",
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    return true;
  } catch {
    return false;
  }
}

const AutoRefreshContext = createContext<AutoRefresh | null>(null);

export function AutoRefreshProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [auto] = useState(() =>
    createAutoRefresh({
      refresh: () => startTransition(() => router.refresh()),
      isVisible: () => document.visibilityState === "visible",
      isReachable: serverAnswers,
    }),
  );

  useEffect(() => {
    if (!pending) auto.finished();
  }, [auto, pending]);

  useEffect(() => {
    auto.start();
    window.addEventListener("focus", auto.trigger);
    document.addEventListener("visibilitychange", auto.trigger);
    return () => {
      window.removeEventListener("focus", auto.trigger);
      document.removeEventListener("visibilitychange", auto.trigger);
      auto.stop();
    };
  }, [auto]);

  return <AutoRefreshContext value={auto}>{children}</AutoRefreshContext>;
}

/** Pauses the automatic refresh while `active` (running action, open question). */
export function usePauseAutoRefresh(active: boolean): void {
  const auto = useContext(AutoRefreshContext);
  useEffect(() => {
    if (active) return auto?.block();
  }, [auto, active]);
}
