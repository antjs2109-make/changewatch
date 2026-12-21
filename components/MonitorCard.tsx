"use client";

import { severityFromScore, type Severity } from "@/lib/diff";
import { formatUtc, SEVERITY_STYLES, severityLabel, truncate } from "@/lib/format";
import type { MonitorView } from "@/lib/types";
import { displayHost } from "@/lib/url";

interface MonitorCardProps {
  monitor: MonitorView;
  index: number;
  selected: boolean;
  scanning: boolean;
  onSelect: () => void;
  onScan: () => void;
}

function ExternalIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M6.5 3.5H3.8A1.3 1.3 0 0 0 2.5 4.8v7.4a1.3 1.3 0 0 0 1.3 1.3h7.4a1.3 1.3 0 0 0 1.3-1.3V9.5" strokeLinecap="round" />
      <path d="M9 2.5h4.5V7M13.2 2.8 7.5 8.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MonitorCard({ monitor, index, selected, scanning, onSelect, onScan }: MonitorCardProps) {
  const latest = monitor.latestSnapshot;
  const diff = monitor.latestDiff;
  const score = latest?.changeScore ?? 0;
  const severity: Severity = severityFromScore(score);
  const style = SEVERITY_STYLES[severity];
  const added = diff?.addedLines ?? [];
  const removed = diff?.removedLines ?? [];

  return (
    <article
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      className={`group relative min-w-0 cursor-pointer rounded-2xl border p-4 outline-none transition-all duration-200 focus-visible:ring-2 focus-visible:ring-emerald-400/70 ${
        selected
          ? "border-emerald-400/50 bg-emerald-400/[0.07] shadow-[0_0_0_1px_rgba(52,211,153,0.25),0_18px_40px_-24px_rgba(16,185,129,0.55)]"
          : "border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.05]"
      }`}
    >
      {/* Top row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] text-slate-500">{String(index + 1).padStart(2, "0")}</span>
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider ${style.badge}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
            {severityLabel(severity)} · {score}
          </span>
        </div>
        <span className="truncate rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-slate-400">
          {monitor.category ?? "Monitored page"}
        </span>
      </div>

      {/* Title */}
      <h3 className="mt-3 line-clamp-2 break-words text-[15px] font-semibold leading-snug text-slate-50">
        {monitor.title}
      </h3>

      {/* Host */}
      <div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[11.5px] text-slate-400">
        <span className="truncate">{displayHost(monitor.url)}</span>
        <a
          href={monitor.url}
          target="_blank"
          rel="noreferrer noopener"
          onClick={(e) => e.stopPropagation()}
          className="inline-flex items-center text-slate-500 transition hover:text-emerald-300"
          aria-label={`Open ${monitor.url} in a new tab`}
        >
          <ExternalIcon />
        </a>
      </div>

      {/* Change summary */}
      {diff ? (
        <p className="mt-3 line-clamp-2 break-words text-[12.5px] leading-relaxed text-slate-300">{truncate(diff.summary, 190)}</p>
      ) : latest ? (
        <p className="mt-3 text-[12.5px] text-slate-400">Baseline captured — scan again to detect changes.</p>
      ) : (
        <p className="mt-3 text-[12.5px] text-slate-400">No snapshot yet — run the first scan.</p>
      )}

      {/* Mini diff preview */}
      {(added.length > 0 || removed.length > 0) && (
        <div className="mt-3 space-y-1 overflow-hidden rounded-lg border border-white/5 bg-slate-950/50 px-2.5 py-2 font-mono text-[10.5px] leading-relaxed">
          {removed.slice(0, 1).map((line, i) => (
            <div key={`r-${i}`} className="truncate text-rose-300/90">
              <span className="mr-1 select-none">−</span>
              {line || "\u00A0"}
            </div>
          ))}
          {added.slice(0, 2).map((line, i) => (
            <div key={`a-${i}`} className="truncate text-emerald-300/90">
              <span className="mr-1 select-none">+</span>
              {line || "\u00A0"}
            </div>
          ))}
        </div>
      )}

      {/* Footer */}
      <div className="mt-4 flex items-center justify-between gap-2">
        <div className="min-w-0 text-[10.5px] text-slate-500">
          <div className="truncate">
            {latest ? `Checked ${formatUtc(latest.fetchedAt)}` : "Never checked"}
          </div>
          <div className="truncate">
            {monitor.snapshots.length} version{monitor.snapshots.length === 1 ? "" : "s"} ·{" "}
            {monitor.diffs.length} diff{monitor.diffs.length === 1 ? "" : "s"}
            {latest?.source === "simulator" ? " · simulated" : latest?.derived ? " · illustrative before" : ""}
          </div>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onScan();
          }}
          disabled={scanning}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1.5 text-[11.5px] font-semibold text-emerald-200 transition hover:bg-emerald-400/20 disabled:cursor-wait disabled:opacity-60"
        >
          {scanning ? (
            <>
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-emerald-300/30 border-t-emerald-300" />
              Scanning
            </>
          ) : (
            <>Scan now</>
          )}
        </button>
      </div>
    </article>
  );
}
