"use client";

import { formatUtc } from "@/lib/format";
import type { RunLogEntry } from "@/lib/types";

interface RunLogProps {
  entries: RunLogEntry[];
}

const STATUS_DOT: Record<RunLogEntry["status"], string> = {
  changed: "bg-emerald-400",
  ok: "bg-emerald-400",
  unchanged: "bg-sky-400",
  fallback: "bg-amber-400",
  error: "bg-rose-400",
  info: "bg-slate-400",
  blocked: "bg-rose-400",
};

const STATUS_TEXT: Record<RunLogEntry["status"], string> = {
  changed: "text-emerald-200",
  ok: "text-emerald-200",
  unchanged: "text-sky-200",
  fallback: "text-amber-200",
  error: "text-rose-200",
  info: "text-slate-300",
  blocked: "text-rose-200",
};

const KIND_BADGE: Record<RunLogEntry["kind"], string> = {
  seed: "bg-violet-400/15 text-violet-300 ring-violet-400/30",
  scan: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/30",
  add: "bg-sky-400/15 text-sky-300 ring-sky-400/30",
  system: "bg-slate-400/15 text-slate-300 ring-slate-400/30",
  simulator: "bg-fuchsia-400/15 text-fuchsia-300 ring-fuchsia-400/30",
};

export function RunLog({ entries }: RunLogProps) {
  const ordered = [...entries].sort((a, b) => b.at - a.at);

  return (
    <div className="flex min-h-0 flex-col rounded-2xl border border-white/10 bg-white/[0.035] p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">Run log</h3>
          <p className="mt-0.5 text-[12px] text-slate-400">
            Every seeded load, monitor add, live scan, fallback, and keyless simulator run (live diff + SSRF block) is
            recorded with a timestamp.
          </p>
        </div>
        <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-slate-400">
          {entries.length} event{entries.length === 1 ? "" : "s"}
        </span>
      </div>

      <ol className="diff-scroll mt-4 max-h-[320px] space-y-1.5 overflow-y-auto pr-1" aria-live="polite">
        {ordered.map((entry) => (
          <li
            key={entry.id}
            className="cw-fade-up flex items-start gap-2.5 rounded-lg border border-white/[0.06] bg-slate-950/40 px-3 py-2"
          >
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[entry.status]}`} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-mono text-[10.5px] text-slate-500">{formatUtc(entry.at, { seconds: true })}</span>
                <span
                  className={`rounded-full px-1.5 py-px text-[9.5px] font-bold uppercase tracking-wider ring-1 ring-inset ${KIND_BADGE[entry.kind]}`}
                >
                  {entry.kind}
                </span>
                <span className="min-w-0 flex-1 truncate text-[11px] text-slate-400">{entry.monitorTitle}</span>
              </div>
              <p className={`mt-0.5 break-words text-[12px] leading-relaxed ${STATUS_TEXT[entry.status]}`}>
                {entry.message}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
