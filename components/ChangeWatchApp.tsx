"use client";

import { useMemo, useRef, useState } from "react";
import { buildSeedRunLog, buildSeedState } from "@/lib/seed";
import { SEVERITY_STYLES, severityLabel } from "@/lib/format";
import type { SimulatorOutcome } from "@/lib/simulator";
import type {
  AddMonitorHandler,
  AddMonitorHandlerResult,
  RunLogEntry,
  ScanHandler,
  ScanResultSummary,
  WatchView,
} from "@/lib/types";
import { AddMonitorForm } from "./AddMonitorForm";
import { DiffInspector } from "./DiffInspector";
import { MonitorCard } from "./MonitorCard";
import { RunLog } from "./RunLog";

interface ChangeWatchAppProps {
  view: WatchView;
  initialMonitorId?: string;
  onScan: ScanHandler;
  onAddMonitor: AddMonitorHandler;
  onSimulate?: () => Promise<SimulatorOutcome>;
  onResetDemo?: () => void;
}

const SEED_RUNS: RunLogEntry[] = buildSeedRunLog(buildSeedState());

function sourceMeta(view: WatchView): { label: string; dot: string; pill: string } {
  if (view.source === "convex") {
    return {
      label: "Convex live · reactive queries",
      dot: "bg-emerald-400 cw-live-dot",
      pill: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
    };
  }
  if (view.source === "seed" || view.loading) {
    return {
      label: "Pre-crawled preview · connecting…",
      dot: "bg-sky-400",
      pill: "border-sky-400/30 bg-sky-400/10 text-sky-200",
    };
  }
  return {
    label: "Demo mode · browser storage",
    dot: "bg-sky-400",
    pill: "border-sky-400/30 bg-sky-400/10 text-sky-200",
  };
}

export function ChangeWatchApp({ view, initialMonitorId, onScan, onAddMonitor, onSimulate, onResetDemo }: ChangeWatchAppProps) {
  const [selectedId, setSelectedId] = useState<string | null>(initialMonitorId ?? null);
  const [scanningId, setScanningId] = useState<string | null>(null);
  const [banners, setBanners] = useState<Record<string, ScanResultSummary>>({});
  const [runs, setRuns] = useState<RunLogEntry[]>(SEED_RUNS);
  const [simulating, setSimulating] = useState(false);
  const [simResult, setSimResult] = useState<SimulatorOutcome | null>(null);
  const [simElapsedMs, setSimElapsedMs] = useState<number | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const runSeq = useRef(0);
  const runBase = Date.now();

  const selected = useMemo(() => {
    if (selectedId) {
      const hit = view.monitors.find((m) => m.id === selectedId);
      if (hit) return hit;
    }
    return view.monitors.find((m) => m.latestDiff) ?? view.monitors[0] ?? null;
  }, [selectedId, view.monitors]);

  const stats = useMemo(() => {
    const withChanges = view.monitors.filter((m) => m.latestSnapshot && m.latestSnapshot.changeScore > 0).length;
    const topScore = view.monitors.reduce((max, m) => Math.max(max, m.latestSnapshot?.changeScore ?? 0), 0);
    return { monitors: view.monitors.length, withChanges, topScore };
  }, [view.monitors]);

  function appendRun(entry: Omit<RunLogEntry, "id">) {
    runSeq.current += 1;
    const id = `run-${entry.at}-${runBase.toString(36)}-${runSeq.current}`;
    setRuns((prev) => [...prev, { ...entry, id }]);
  }

  async function handleScan(monitorId: string) {
    if (scanningId) return;
    const monitor = view.monitors.find((m) => m.id === monitorId);
    const monitorTitle = monitor?.title ?? "Monitor";
    setScanningId(monitorId);
    setSelectedId(monitorId);
    try {
      const summary = await onScan(monitorId);
      setBanners((prev) => ({ ...prev, [monitorId]: summary }));
      const status: RunLogEntry["status"] =
        summary.status === "fallback"
          ? "fallback"
          : summary.status === "error"
            ? "error"
            : summary.unchanged
              ? "unchanged"
              : summary.changeScore && summary.changeScore > 0
                ? "changed"
                : "ok";
      appendRun({
        at: Date.now(),
        monitorId,
        monitorTitle,
        kind: "scan",
        status,
        message: summary.message,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Scan failed unexpectedly. Showing the pre-crawled snapshot comparison instead.";
      const summary: ScanResultSummary = { status: "fallback", reason: "network", message };
      setBanners((prev) => ({ ...prev, [monitorId]: summary }));
      appendRun({ at: Date.now(), monitorId, monitorTitle, kind: "scan", status: "fallback", message });
    } finally {
      setScanningId(null);
    }
  }

  async function handleAdd(input: { url: string; title?: string }): Promise<AddMonitorHandlerResult> {
    try {
      const result = await onAddMonitor(input);
      if (result.ok) {
        appendRun({
          at: Date.now(),
          monitorId: result.id ?? null,
          monitorTitle: result.title ?? result.url ?? "New monitor",
          kind: "add",
          status: "info",
          message: `Monitor added (${result.url ?? input.url}) — run the first scan to capture a baseline.`,
        });
        if (result.id) setSelectedId(result.id);
      }
      return result;
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Could not add this monitor." };
    }
  }

  // Keyless one-click demo: ① live diff highlight on a sample page and
  // ② internal-IP requests blocked by the SSRF guard — badge + run log.
  async function handleSimulate() {
    if (simulating || !onSimulate) return;
    setSimulating(true);
    setSimError(null);
    const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const result = await onSimulate();
      const finishedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
      setSimElapsedMs(Math.max(1, Math.round(finishedAt - startedAt)));
      setSimResult(result);
      setSelectedId(result.monitorId);
      appendRun({
        at: result.at,
        monitorId: result.monitorId,
        monitorTitle: result.monitorTitle,
        kind: "simulator",
        status: "changed",
        message: `Live diff simulator · score ${result.changeScore} (${severityLabel(result.severity)}) · +${result.addedLines.length} / −${result.removedLines.length} lines — keyless simulation, no Firecrawl key used`,
      });
      const blocked = result.probes.filter((p) => p.blocked);
      appendRun({
        at: result.at + 1,
        monitorId: null,
        monitorTitle: "SSRF guard",
        kind: "simulator",
        status: "blocked",
        message: `SSRF guard blocked ${blocked.length}/${result.probes.length} internal requests — ${blocked
          .map((p) => `${p.url} (${p.rule})`)
          .join(", ")}`,
      });
    } catch (err) {
      setSimError(err instanceof Error ? err.message : "The live-diff simulator failed unexpectedly.");
    } finally {
      setSimulating(false);
    }
  }

  const meta = sourceMeta(view);
  const simSev = simResult ? SEVERITY_STYLES[simResult.severity] : SEVERITY_STYLES.none;

  return (
    <div className="flex min-h-screen flex-col">
      {/* Top bar */}
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#05080f]/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <a href="#top" className="flex min-w-0 items-center gap-2.5">
            <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-500 font-mono text-[11px] font-black text-emerald-950 shadow-[0_8px_24px_-8px_rgba(52,211,153,0.9)]">
              CW
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-[#05080f] bg-emerald-300" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-bold tracking-tight text-slate-50">ChangeWatch</span>
              <span className="hidden text-[10.5px] text-slate-500 sm:block">
                change detection &amp; briefing for pages that matter
              </span>
            </span>
          </a>

          <div className="flex items-center gap-2">
            <nav className="hidden items-center gap-1 md:flex" aria-label="Sections">
              <a href="#feed" className="rounded-lg px-2.5 py-1.5 text-[12px] text-slate-400 transition hover:bg-white/5 hover:text-slate-100">
                Feed
              </a>
              <a href="#simulator" className="rounded-lg px-2.5 py-1.5 text-[12px] text-slate-400 transition hover:bg-white/5 hover:text-slate-100">
                Simulator
              </a>
              <a href="#inspector" className="rounded-lg px-2.5 py-1.5 text-[12px] text-slate-400 transition hover:bg-white/5 hover:text-slate-100">
                Diff inspector
              </a>
              <a href="#add-log" className="rounded-lg px-2.5 py-1.5 text-[12px] text-slate-400 transition hover:bg-white/5 hover:text-slate-100">
                Add &amp; run log
              </a>
            </nav>
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-medium ${meta.pill}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
              <span className="max-w-[130px] truncate sm:max-w-[240px]">{meta.label}</span>
            </span>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1 pb-14">
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div className="mx-auto max-w-6xl px-4 pb-8 pt-10 sm:px-6 sm:pt-14">
            <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-emerald-300/90">
              <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1">
                Build Break · Week 1
              </span>
              <span className="text-slate-500">Convex + Firecrawl</span>
            </div>

            <h1 className="mt-4 max-w-3xl text-3xl font-extrabold leading-[1.12] tracking-tight text-slate-50 sm:text-5xl">
              Know the moment a page changes —
              <span className="bg-gradient-to-r from-emerald-300 via-teal-200 to-sky-300 bg-clip-text text-transparent">
                {" "}
                line by line.
              </span>
            </h1>
            <p className="mt-4 max-w-2xl text-[14.5px] leading-relaxed text-slate-300 sm:text-base">
              ChangeWatch watches grant notices, policy pages, hackathon rules, and competitor pricing. When a
              deadline moves or a line is edited, you get the exact before/after diff, a deterministic change
              score, and a plain-language summary — with zero login.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11.5px] text-slate-300">
                <span className="text-emerald-300">⚡</span> Pre-crawled diffs render instantly
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11.5px] text-slate-300">
                <span className="text-emerald-300">🛰</span> Live scan via Firecrawl + Convex action
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11.5px] text-slate-300">
                <span className="text-amber-300">🛟</span> Graceful fallback when the crawl can’t run
              </span>
            </div>

            {/* Keyless 1-click simulator: live diff + SSRF block */}
            <div
              id="simulator"
              className="mt-6 scroll-mt-24 rounded-2xl border border-emerald-400/25 bg-gradient-to-br from-emerald-400/[0.09] via-teal-400/[0.04] to-transparent p-4 sm:p-5"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-emerald-300/90">
                    Keyless demo · no Firecrawl key, no login · under 10 s
                  </div>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-slate-300">
                    ① 샘플 페이지를 실시간 diff 하이라이트로 갱신&nbsp;&nbsp;② 내부 IP 요청을 SSRF 가드가 차단한 배지·로그를
                    함께 시연합니다.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="simulator-button"
                  onClick={() => void handleSimulate()}
                  disabled={simulating || !onSimulate}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-300 px-4 py-2.5 text-sm font-bold text-emerald-950 shadow-[0_10px_30px_-10px_rgba(52,211,153,0.9)] transition hover:brightness-110 disabled:cursor-wait disabled:opacity-60"
                >
                  {simulating ? (
                    <>
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-emerald-900/30 border-t-emerald-900" />
                      시뮬레이션 실행 중…
                    </>
                  ) : (
                    <>
                      <span aria-hidden="true">▶</span> Live Diff + SSRF 차단 시뮬레이터
                    </>
                  )}
                </button>
              </div>

              {simError && (
                <p
                  role="alert"
                  className="mt-3 rounded-lg border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-[12px] text-rose-200"
                >
                  {simError}
                </p>
              )}

              {simResult && (
                <div
                  className="cw-fade-up mt-4 grid gap-3 md:grid-cols-2"
                  data-testid="simulator-result"
                  aria-live="polite"
                >
                  {/* ① Live diff */}
                  <div className="min-w-0 rounded-xl border border-emerald-400/25 bg-slate-950/50 p-3.5" data-testid="simulator-diff">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300 ring-1 ring-inset ring-emerald-400/30">
                        ① Live diff
                      </span>
                      <span
                        data-testid="simulator-score"
                        className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider ${simSev.badge}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${simSev.dot}`} />
                        {severityLabel(simResult.severity)} · {simResult.changeScore}
                      </span>
                      <span className="ml-auto font-mono text-[10px] text-slate-500">
                        {simElapsedMs !== null ? `${simElapsedMs} ms · ` : ""}keyless
                      </span>
                    </div>
                    <p className="mt-2 break-words text-[12.5px] font-semibold text-slate-100">{simResult.monitorTitle}</p>
                    <p className="mt-0.5 break-words text-[11.5px] leading-relaxed text-slate-400">{simResult.summary}</p>
                    <div className="diff-scroll mt-2 max-h-[150px] space-y-1 overflow-y-auto rounded-lg border border-white/5 bg-slate-950/70 px-2.5 py-2 font-mono text-[10.5px] leading-relaxed">
                      {simResult.removedLines.slice(0, 3).map((line, i) => (
                        <div
                          key={`sim-r-${i}`}
                          data-testid="simulator-diff-removed"
                          className="whitespace-pre-wrap break-words text-rose-300/90"
                        >
                          <span className="mr-1 select-none">−</span>
                          {line || "\u00A0"}
                        </div>
                      ))}
                      {simResult.addedLines.slice(0, 4).map((line, i) => (
                        <div
                          key={`sim-a-${i}`}
                          data-testid="simulator-diff-added"
                          className="whitespace-pre-wrap break-words text-emerald-300/90"
                        >
                          <span className="mr-1 select-none">+</span>
                          {line || "\u00A0"}
                        </div>
                      ))}
                    </div>
                    <p className="mt-2 text-[10.5px] text-slate-500">
                      Simulated re-crawl (source: simulator) · the Diff Inspector below switched to this monitor’s new
                      diff.
                    </p>
                  </div>

                  {/* ② SSRF guard */}
                  <div className="min-w-0 rounded-xl border border-rose-400/25 bg-slate-950/50 p-3.5" data-testid="simulator-ssrf">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-rose-400/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-300 ring-1 ring-inset ring-rose-400/30">
                        ② SSRF guard
                      </span>
                      <span
                        data-testid="simulator-ssrf-summary"
                        className="rounded-full bg-rose-400/15 px-2 py-0.5 text-[10px] font-bold tracking-wider text-rose-200"
                      >
                        {simResult.probes.filter((p) => p.blocked).length}/{simResult.probes.length} BLOCKED
                      </span>
                    </div>
                    <ul className="mt-2 space-y-2">
                      {simResult.probes.map((probe) => (
                        <li
                          key={probe.url}
                          data-testid="simulator-ssrf-probe"
                          className="rounded-lg border border-white/5 bg-slate-950/70 px-2.5 py-2"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <code className="min-w-0 break-all font-mono text-[11px] text-slate-200">{probe.url}</code>
                            <span
                              className={`ml-auto shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider ring-1 ring-inset ${
                                probe.blocked
                                  ? "bg-rose-500/15 text-rose-300 ring-rose-500/40"
                                  : "bg-amber-400/15 text-amber-300 ring-amber-400/30"
                              }`}
                            >
                              {probe.blocked ? `BLOCKED · ${probe.code}` : "ALLOWED"}
                            </span>
                          </div>
                          <div className="mt-1 text-[10.5px] text-slate-400">rule: {probe.rule}</div>
                          <div className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{probe.message}</div>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-[10.5px] text-slate-500">
                      Validated by the same <code className="font-mono">validateMonitorUrl</code> guard used by the Add
                      monitor form, <code className="font-mono">/api/scan</code>, and the Convex{" "}
                      <code className="font-mono">scanUrl</code> action — logged in the Run log below.
                    </p>
                  </div>
                </div>
              )}
            </div>

            <dl className="mt-7 grid max-w-xl grid-cols-3 gap-3">
              <div className="rounded-xl border border-white/10 bg-white/[0.035] px-3.5 py-2.5">
                <dt className="text-[10.5px] uppercase tracking-wider text-slate-500">Monitors</dt>
                <dd className="mt-0.5 font-mono text-xl font-bold text-slate-50">{stats.monitors}</dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.035] px-3.5 py-2.5">
                <dt className="text-[10.5px] uppercase tracking-wider text-slate-500">Tracked changes</dt>
                <dd className="mt-0.5 font-mono text-xl font-bold text-emerald-300">{stats.withChanges}</dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.035] px-3.5 py-2.5">
                <dt className="text-[10.5px] uppercase tracking-wider text-slate-500">Top change score</dt>
                <dd className="mt-0.5 font-mono text-xl font-bold text-amber-300">{stats.topScore}</dd>
              </div>
            </dl>

            <p className="mt-5 text-[11.5px] text-slate-500">
              Try it in 3 seconds → hit <span className="font-semibold text-slate-300">▶ Live Diff + SSRF 차단 시뮬레이터</span>{" "}
              (keyless) → or pick a card → read the red/green lines → hit{" "}
              <span className="font-semibold text-slate-300">Scan now</span>.
            </p>
          </div>
        </section>

        {/* Monitor feed */}
        <section id="feed" className="mx-auto max-w-6xl scroll-mt-20 px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-100 sm:text-lg">Monitor feed</h2>
              <p className="text-[12px] text-slate-400">
                Pre-seeded real public pages (captured 2026-12-20). Click a card to inspect its diff.
              </p>
            </div>
            <span className="hidden text-[11px] text-slate-500 sm:inline">Updates live when Convex is connected</span>
          </div>

          {view.monitors.length === 0 ? (
            <div className="mt-3 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] px-5 py-10 text-center text-sm text-slate-400">
              No monitors yet. Add a public URL below to get started.
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {view.monitors.map((monitor, index) => (
                <MonitorCard
                  key={monitor.id}
                  monitor={monitor}
                  index={index}
                  selected={selected?.id === monitor.id}
                  scanning={scanningId === monitor.id}
                  onSelect={() => setSelectedId(monitor.id)}
                  onScan={() => void handleScan(monitor.id)}
                />
              ))}
            </div>
          )}
        </section>

        {/* Diff inspector */}
        <section id="inspector" className="mx-auto mt-6 max-w-6xl scroll-mt-20 px-4 sm:px-6">
          {selected ? (
            <DiffInspector
              monitor={selected}
              scanning={scanningId === selected.id}
              banner={banners[selected.id] ?? null}
              onScan={() => void handleScan(selected.id)}
            />
          ) : (
            <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.02] px-5 py-12 text-center text-sm text-slate-400">
              Select a monitor to inspect its diff.
            </div>
          )}
        </section>

        {/* Add + Run log */}
        <section id="add-log" className="mx-auto mt-6 max-w-6xl scroll-mt-20 px-4 sm:px-6">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <AddMonitorForm onAdd={handleAdd} />
            <RunLog entries={runs} />
          </div>
        </section>

        {/* How it works + roadmap */}
        <section className="mx-auto mt-8 max-w-6xl px-4 sm:px-6">
          <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-5">
            <h2 className="text-sm font-bold text-slate-100">Two paths, one screen — built for demo reliability</h2>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.05] p-3.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">Live path</div>
                <p className="mt-1 text-[12.5px] leading-relaxed text-slate-300">
                  <span className="font-semibold text-slate-100">Scan now</span> calls the Firecrawl scrape
                  (Convex <code className="rounded bg-black/30 px-1 font-mono text-[11px]">scanUrl</code> action in
                  Convex mode, <code className="rounded bg-black/30 px-1 font-mono text-[11px]">/api/scan</code> in
                  demo mode) → markdown is hashed → line diff vs the latest snapshot → stored in Convex
                  (<code className="rounded bg-black/30 px-1 font-mono text-[11px]">snapshots</code>,{" "}
                  <code className="rounded bg-black/30 px-1 font-mono text-[11px]">diffs</code>) → the reactive query
                  updates the screen without a reload.
                </p>
              </div>
              <div className="rounded-xl border border-amber-400/20 bg-amber-400/[0.05] p-3.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">Fallback path</div>
                <p className="mt-1 text-[12.5px] leading-relaxed text-slate-300">
                  If the key is missing, credits are exhausted, the rate limit hits, or the target blocks the
                  crawl, the scan returns a typed fallback and the UI shows a clear notice — the{" "}
                  <span className="font-semibold text-slate-100">Pre-crawled snapshots</span> tab (bundled real
                  captures from 2026-12-20) stays fully usable, and nothing in state is overwritten with fake
                  data.
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3 text-[11px] text-slate-500">
              <span className="font-semibold uppercase tracking-wider text-slate-400">Roadmap (not built in Week 1):</span>
              <span className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5">W2 · Sentry — errors &amp; latency</span>
              <span className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5">W3 · Supermemory — change-history Q&amp;A</span>
              <span className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5">W4 · Mastra — agent briefing</span>
              <span className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5">W5 · WorkOS — auth &amp; team sharing</span>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10 bg-[#05080f]/60">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-5 text-[11.5px] text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            ChangeWatch · Week 1 MVP · Convex reactive DB + Firecrawl markdown scrape + deterministic diff. No
            login, no ads, no tracking.
          </p>
          <div className="flex items-center gap-3">
            <span>Snapshots captured 2026-12-20 · before states are labeled illustrative</span>
            {onResetDemo && (
              <button
                type="button"
                onClick={onResetDemo}
                className="rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-slate-400 transition hover:border-rose-400/40 hover:text-rose-300"
              >
                Reset local demo data
              </button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
