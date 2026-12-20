"use client";

import { useEffect } from "react";

/**
 * Route-level error boundary. Even if a live Convex query or a scan fails at
 * render time, the visitor gets a clear recovery screen instead of a crash.
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("ChangeWatch route error:", error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-lg rounded-2xl border border-rose-400/25 bg-rose-400/[0.06] p-6 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-rose-400/15 text-lg text-rose-300">
          !
        </div>
        <h1 className="mt-3 text-lg font-bold text-slate-50">Something went wrong on this screen</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">
          The pre-crawled demo data is bundled with the app, so a retry usually brings the feed right back. If you
          are connected to Convex, check that <code className="rounded bg-black/30 px-1 font-mono text-[12px]">NEXT_PUBLIC_CONVEX_URL</code>{" "}
          is reachable.
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={reset}
            className="rounded-xl bg-emerald-400 px-4 py-2 text-sm font-bold text-emerald-950 transition hover:bg-emerald-300"
          >
            Try again
          </button>
          <a
            href="/"
            className="rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-slate-200 transition hover:bg-white/5"
          >
            Back to ChangeWatch
          </a>
        </div>
      </div>
    </div>
  );
}
