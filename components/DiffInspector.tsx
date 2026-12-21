"use client";

import { useEffect, useMemo, useState } from "react";
import { severityFromScore } from "@/lib/diff";
import { formatUtc, SEVERITY_STYLES, severityLabel, shortHash } from "@/lib/format";
import type { MonitorView, ScanResultSummary, SnapshotRecord } from "@/lib/types";
import { displayHost } from "@/lib/url";
import { DiffView } from "./DiffView";

interface DiffInspectorProps {
  monitor: MonitorView;
  scanning: boolean;
  banner: ScanResultSummary | null;
  onScan: () => void;
}

type Tab = "diff" | "snapshots" | "history";

function Banner({ banner, hasSnapshots }: { banner: ScanResultSummary; hasSnapshots: boolean }) {
  const styles: Record<string, { box: string; title: string; icon: string }> = {
    fallback: {
      box: "border-amber-400/30 bg-amber-400/[0.08] text-amber-100",
      title: "text-amber-300",
      icon: "⚠",
    },
    error: {
      box: "border-rose-400/30 bg-rose-400/[0.08] text-rose-100",
      title: "text-rose-300",
      icon: "✕",
    },
    ok: {
      box: "border-emerald-400/30 bg-emerald-400/[0.08] text-emerald-100",
      title: "text-emerald-300",
      icon: "✓",
    },
  };
  const isUnchanged = banner.status === "ok" && banner.unchanged;
  const key = banner.status;
  const s = isUnchanged
    ? { box: "border-sky-400/30 bg-sky-400/[0.08] text-sky-100", title: "text-sky-300", icon: "✓" }
    : styles[key] ?? styles.error;
  const title =
    banner.status === "fallback"
      ? "Live scan unavailable — graceful fallback"
      : banner.status === "error"
        ? "Scan error"
        : banner.unchanged
          ? "Live scan complete — no changes"
          : banner.changeScore && banner.changeScore > 0
            ? `Live scan complete · change score ${banner.changeScore} (${banner.severity ?? "low"})`
            : "Live scan complete — baseline saved";

  return (
    <div className={`cw-fade-up flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${s.box}`} role="status">
      <span className={`mt-0.5 font-mono text-xs ${s.title}`}>{s.icon}</span>
      <div className="min-w-0">
        <div className={`text-[12px] font-semibold uppercase tracking-wider ${s.title}`}>{title}</div>
        <p className="mt-0.5 leading-relaxed opacity-95">{banner.message}</p>
        {banner.status === "fallback" && (
          <p className="mt-1 text-[11.5px] opacity-75">
            {hasSnapshots
              ? "Nothing in this monitor was changed — the pre-crawled before/after comparison below is still the latest stored evidence."
              : "This monitor has no snapshot yet. Add FIRECRAWL_API_KEY (or retry when the crawl is available) to run the first live scan."}
          </p>
        )}
      </div>
    </div>
  );
}

function MarkdownColumn({ snapshot, role }: { snapshot: SnapshotRecord; role: "Before" | "After" }) {
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-slate-950/60">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2">
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
            role === "Before"
              ? "bg-rose-400/15 text-rose-300 ring-1 ring-inset ring-rose-400/30"
              : "bg-emerald-400/15 text-emerald-300 ring-1 ring-inset ring-emerald-400/30"
          }`}
        >
          {role}
        </span>
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-slate-300">{snapshot.label ?? snapshot.id}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
          snapshot.source === "simulator"
              ? "bg-fuchsia-400/15 text-fuchsia-300 ring-1 ring-inset ring-fuchsia-400/30"
              : snapshot.derived
                ? "bg-violet-400/15 text-violet-300 ring-1 ring-inset ring-violet-400/30"
                : "bg-white/[0.06] text-slate-300 ring-1 ring-inset ring-white/10"
          }`}
        >
          {snapshot.source === "simulator"
            ? "simulated · keyless"
            : snapshot.derived
              ? "illustrative reconstruction"
              : "captured"}
        </span>
      </div>
      <div className="flex items-center justify-between border-b border-white/5 px-3 py-1.5 font-mono text-[10px] text-slate-500">
        <span>{formatUtc(snapshot.fetchedAt)}</span>
        <span>
          sha256 {shortHash(snapshot.contentHash)} · score {snapshot.changeScore}
        </span>
      </div>
      <pre className="diff-scroll max-h-[440px] overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-[11.5px] leading-relaxed text-slate-200">
        {snapshot.contentMd}
      </pre>
    </div>
  );
}

export function DiffInspector({ monitor, scanning, banner, onScan }: DiffInspectorProps) {
  const [tab, setTab] = useState<Tab>("diff");

  // When the user picks another monitor, return to the most useful tab.
  useEffect(() => {
    setTab("diff");
  }, [monitor.id]);

  const latest = monitor.latestSnapshot;
  const latestDiff = monitor.latestDiff;
  const score = latest?.changeScore ?? 0;
  const severity = severityFromScore(score);
  const sevStyle = SEVERITY_STYLES[severity];

  const fromSnapshot = useMemo(() => {
    if (!latestDiff) return null;
    return monitor.snapshots.find((s) => s.id === latestDiff.fromSnapshotId) ?? null;
  }, [latestDiff, monitor.snapshots]);

  const tabs: { id: Tab; label: string }[] = [
    { id: "diff", label: "Line diff" },
    { id: "snapshots", label: "Pre-crawled snapshots" },
    { id: "history", label: `Version history (${monitor.snapshots.length})` },
  ];

  return (
    <section
      aria-label="Diff inspector"
      className="flex min-w-0 flex-col rounded-2xl border border-white/10 bg-white/[0.035] p-4 shadow-[0_30px_80px_-50px_rgba(0,0,0,0.9)] sm:p-5"
    >
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-slate-400">
              {monitor.category ?? "Monitored page"}
            </span>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider ${sevStyle.badge}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${sevStyle.dot}`} />
              {severityLabel(severity)} RISK · {score}/100
            </span>
            {monitor.status === "pending" && (
              <span className="rounded-full bg-slate-500/15 px-2 py-0.5 text-[10px] font-semibold text-slate-300 ring-1 ring-inset ring-slate-500/30">
                AWAITING FIRST SCAN
              </span>
            )}
          </div>
          <h2 className="mt-2 break-words text-lg font-semibold leading-snug text-slate-50 sm:text-xl">
            {monitor.title}
          </h2>
          <a
            href={monitor.url}
            target="_blank"
            rel="noreferrer noopener"
            className="mt-1 inline-block max-w-full truncate font-mono text-[11.5px] text-slate-400 underline decoration-slate-600 underline-offset-4 transition hover:text-emerald-300 hover:decoration-emerald-400"
          >
            {monitor.url}
          </a>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
            <span>Host: {displayHost(monitor.url)}</span>
            <span>Last checked: {monitor.lastCheckedAt ? formatUtc(monitor.lastCheckedAt) : "never"}</span>
            <span>Last hash: {shortHash(monitor.lastHash)}</span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <div className="hidden w-36 sm:block">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-500">
              <span>Change score</span>
              <span className={sevStyle.label}>{score}</span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div className={`h-full rounded-full ${sevStyle.bar} transition-all duration-500`} style={{ width: `${Math.max(4, score)}%` }} />
            </div>
          </div>
          <button
            type="button"
            onClick={onScan}
            disabled={scanning}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-4 py-2.5 text-sm font-bold text-emerald-950 shadow-[0_10px_30px_-10px_rgba(52,211,153,0.8)] transition hover:bg-emerald-300 disabled:cursor-wait disabled:opacity-60"
          >
            {scanning ? (
              <>
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-emerald-900/30 border-t-emerald-900" />
                Scanning…
              </>
            ) : (
              <>
                <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Scan now
              </>
            )}
          </button>
        </div>
      </div>

      {/* Scan banner */}
      {banner && (
        <div className="mt-4">
          <Banner banner={banner} hasSnapshots={monitor.snapshots.length > 0} />
        </div>
      )}

      {/* Tabs */}
      <div className="mt-5 flex flex-wrap gap-1 border-b border-white/10" role="tablist" aria-label="Inspector views">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`relative rounded-t-lg px-3.5 py-2 text-[12.5px] font-medium transition ${
              tab === t.id
                ? "text-emerald-200 after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-emerald-400"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab body */}
      <div className="mt-4 min-w-0">
        {!latest && (
          <div className="rounded-2xl border border-dashed border-white/15 bg-slate-950/40 px-6 py-10 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-emerald-400/10 text-emerald-300">
              <svg viewBox="0 0 16 16" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <circle cx="7" cy="7" r="4.2" />
                <path d="m10.2 10.2 3.3 3.3" strokeLinecap="round" />
              </svg>
            </div>
            <h3 className="mt-3 text-sm font-semibold text-slate-100">No snapshot for this page yet</h3>
            <p className="mx-auto mt-1.5 max-w-md text-[12.5px] leading-relaxed text-slate-400">
              Run the first scan to capture a baseline with Firecrawl. If live scanning is not configured on this
              deployment, ChangeWatch will say so clearly instead of failing — and the pre-crawled monitors on
              the left keep working.
            </p>
            <button
              type="button"
              onClick={onScan}
              disabled={scanning}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-4 py-2 text-sm font-bold text-emerald-950 transition hover:bg-emerald-300 disabled:opacity-60"
            >
              {scanning ? "Scanning…" : "Run first scan"}
            </button>
          </div>
        )}

        {latest && tab === "diff" && (
          <>
            {latestDiff && fromSnapshot ? (
              <DiffView diff={latestDiff} before={fromSnapshot} after={latest} />
            ) : (
              <div className="rounded-xl border border-white/10 bg-slate-950/40 px-5 py-8 text-center">
                <h3 className="text-sm font-semibold text-slate-100">Baseline captured — no changes to show yet</h3>
                <p className="mx-auto mt-1.5 max-w-md text-[12.5px] leading-relaxed text-slate-400">
                  This monitor has one snapshot ({formatUtc(latest.fetchedAt)}). The next scan that returns
                  different content will produce a line-level diff here automatically.
                </p>
              </div>
            )}
            {monitor.provenance && (
              <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
                <span className="font-semibold text-slate-400">Provenance:</span> {monitor.provenance}
              </p>
            )}
          </>
        )}

        {latest && tab === "snapshots" && (
          <div className="space-y-3">
            <div className={`grid grid-cols-1 gap-3 ${fromSnapshot ? "lg:grid-cols-2" : ""}`}>
              {fromSnapshot && <MarkdownColumn snapshot={fromSnapshot} role="Before" />}
              <MarkdownColumn snapshot={latest} role={fromSnapshot ? "After" : "After"} />
            </div>
            {monitor.provenance && (
              <p className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-slate-400">
                <span className="font-semibold text-slate-300">Snapshot provenance:</span> {monitor.provenance}
              </p>
            )}
          </div>
        )}

        {latest && tab === "history" && (
          <ol className="space-y-2.5">
            {[...monitor.snapshots].reverse().map((s) => (
              <li key={s.id} className="flex flex-col gap-2 rounded-xl border border-white/10 bg-slate-950/40 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] text-emerald-300/90">{formatUtc(s.fetchedAt)}</span>
                    <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-slate-300 ring-1 ring-inset ring-white/10">
                      {s.source}
                    </span>
                    {s.derived && (
                      <span className="rounded-full bg-violet-400/15 px-2 py-0.5 text-[10px] text-violet-300 ring-1 ring-inset ring-violet-400/30">
                        illustrative
                      </span>
                    )}
                    {s.source === "simulator" && (
                      <span className="rounded-full bg-fuchsia-400/15 px-2 py-0.5 text-[10px] text-fuchsia-300 ring-1 ring-inset ring-fuchsia-400/30">
                        simulated · keyless
                      </span>
                    )}
                  </div>
                  <div className="mt-1 truncate text-[12px] text-slate-300">{s.label ?? "Snapshot"}</div>
                </div>
                <div className="flex shrink-0 items-center gap-3 font-mono text-[10.5px] text-slate-500">
                  <span>score {s.changeScore}</span>
                  <span>sha {shortHash(s.contentHash)}</span>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
