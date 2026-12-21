/**
 * Keyless "Live Diff + SSRF Block" simulator.
 *
 * One click in the first screen demonstrates both halves of ChangeWatch
 * without a Firecrawl key or a login:
 *
 *   1. Live diff — a deterministic, clearly labeled *simulated* re-crawl of a
 *      sample page (deadline extended by 7 days / page-updated stamp moved)
 *      runs through the same diff engine and the same store reducer as a real
 *      scan, so the feed, diff highlights, score, and run log update exactly
 *      as they would after a live Firecrawl scan.
 *   2. SSRF guard — internal targets (`http://127.0.0.1:8080/admin`,
 *      `http://169.254.169.254/latest/meta-data/`) are passed through the real
 *      `validateMonitorUrl` guard and returned as BLOCKED badges + run log
 *      entries.
 *
 * Shared by the browser demo store (LocalApp), the Convex mutation
 * (`simulateScan`), and the unit tests. Pure and dependency-free.
 */

import { buildDiff, severityFromScore, type Severity } from "./diff";
import { applyScanOutcome, findLatestSnapshot } from "./storeReducer";
import type { MonitorRecord, ScanOkOutcome, WatchState } from "./types";
import { privateHostRule, validateMonitorUrl } from "./url";

/** Internal addresses the SSRF guard must reject — shown in the simulator panel. */
export const SIMULATOR_SSRF_PROBES = [
  "http://127.0.0.1:8080/admin",
  "http://169.254.169.254/latest/meta-data/",
] as const;

export interface SsrfProbeResult {
  url: string;
  host: string;
  blocked: boolean;
  /** `private_host` when blocked, `allowed` otherwise. */
  code: string;
  /** Which guard rule matched, e.g. "loopback 127.0.0.0/8". */
  rule: string;
  message: string;
}

export interface SimulatorOutcome {
  monitorId: string;
  monitorTitle: string;
  monitorUrl: string;
  at: number;
  addedLines: string[];
  removedLines: string[];
  changeScore: number;
  severity: Severity;
  summary: string;
  message: string;
  probes: SsrfProbeResult[];
}

export interface LocalSimulationResult {
  state: WatchState;
  outcome: SimulatorOutcome;
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** YYYY-MM-DD in KST (UTC+9) — deterministic on server, browser, and Convex. */
export function kstDate(now: number): string {
  const d = new Date(now + KST_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** YYYY-MM-DD HH:MM:SS KST — used for the visible simulated-update stamp. */
export function kstStamp(now: number): string {
  const d = new Date(now + KST_OFFSET_MS);
  return `${kstDate(now)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} KST`;
}

function shiftDotDate(raw: string, days: number): string | null {
  const m = raw.match(/^(\d{4})\.(\d{2})\.(\d{2})$/);
  if (!m) return null;
  const time = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + days * DAY_MS;
  const d = new Date(time);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}`;
}

const DEADLINE_RANGE_RE = /(\d{4}\.\d{2}\.\d{2})(\s*~\s*)(\d{4}\.\d{2}\.\d{2})/;
const PAGE_UPDATED_RE = /^(\s*-\s*Page updated:\s*)\d{4}-\d{2}-\d{2}(\s*)$/m;
const EXTENSION_NOTE_RE = /^\s*-\s*연장 안내:.*$/m;
const GENERIC_STAMP_RE = /^\s*-\s*시뮬레이터 갱신:.*$/m;

/**
 * Deterministic "next state" of a page for the keyless simulator.
 * Never returns the same string as the input: each click moves a deadline
 * end date another 7 days forward and/or refreshes the simulated timestamp.
 */
export function simulatePageUpdate(prevContentMd: string, now: number): string {
  const prev = prevContentMd.replace(/\r\n?/g, "\n");
  let next = prev;

  // 1) Deadline range "YYYY.MM.DD ~ YYYY.MM.DD" → end date +7 days, plus a
  //    visible extension note right below the deadline line.
  const range = next.match(DEADLINE_RANGE_RE);
  if (range) {
    const newEnd = shiftDotDate(range[3], 7);
    if (newEnd && newEnd !== range[3]) {
      const newRange = `${range[1]}${range[2]}${newEnd}`;
      next = next.replace(range[0], newRange);
      const note = `- 연장 안내: 신청 마감이 ${newEnd}까지 7일 연장되었습니다. (시뮬레이션 갱신 · ${kstStamp(now)})`;
      if (EXTENSION_NOTE_RE.test(next)) {
        next = next.replace(EXTENSION_NOTE_RE, note);
      } else {
        next = next.replace(newRange, `${newRange}\n${note}`);
      }
    }
  }

  // 2) "- Page updated: YYYY-MM-DD" → today's date (KST).
  if (PAGE_UPDATED_RE.test(next)) {
    next = next.replace(PAGE_UPDATED_RE, (_m, prefix: string, tail: string) => `${prefix}${kstDate(now)}${tail}`);
  }

  // 3) Guarantee a change on every run (e.g. a second click on the same day):
  //    an explicit, clearly-simulated stamp line.
  if (next === prev) {
    const stamp = `- 시뮬레이터 갱신: ${kstStamp(now)} (keyless live-diff demo, no Firecrawl key used)`;
    if (GENERIC_STAMP_RE.test(next)) {
      next = next.replace(GENERIC_STAMP_RE, stamp);
    } else {
      next = `${next.replace(/\s+$/, "")}\n\n${stamp}`;
    }
  }

  return next;
}

/** Run the real SSRF guard over the probe URLs and report the rule that blocked each. */
export function runSsrfGuardProbes(urls: readonly string[] = SIMULATOR_SSRF_PROBES): SsrfProbeResult[] {
  return urls.map((url) => {
    let host = "";
    try {
      host = new URL(url).hostname;
    } catch {
      host = "";
    }
    const validation = validateMonitorUrl(url);
    if (!validation.ok) {
      return {
        url,
        host,
        blocked: true,
        code: validation.code,
        rule: privateHostRule(host) ?? validation.code,
        message: validation.error,
      };
    }
    return {
      url,
      host,
      blocked: false,
      code: "allowed",
      rule: "public host",
      message: "This URL passes the SSRF guard.",
    };
  });
}

/** Pick the monitor the simulator updates: preferred id, else first with a snapshot. */
export function pickSimulatorTarget(state: WatchState, preferredId?: string): MonitorRecord | null {
  if (preferredId) {
    const hit = state.monitors.find((m) => m.id === preferredId);
    if (hit) return hit;
  }
  const withSnapshot = state.monitors.find((m) => findLatestSnapshot(state, m.id) !== null);
  return withSnapshot ?? state.monitors[0] ?? null;
}

/**
 * Browser-demo (and test) entry point: applies one simulated scan to the local
 * store using the same reducer as a live scan and returns the new state plus
 * the simulator outcome (diff lines, score, SSRF probe results).
 */
export function runLocalSimulation(
  state: WatchState,
  now: number = Date.now(),
  preferredId?: string,
): LocalSimulationResult | null {
  const target = pickSimulatorTarget(state, preferredId);
  if (!target) return null;

  const latest = findLatestSnapshot(state, target.id);
  const prevContent = latest?.contentMd ?? `# ${target.title}\n\n- Page updated: ${kstDate(now)}`;
  const nextContent = simulatePageUpdate(prevContent, now);

  const outcome: ScanOkOutcome = {
    status: "ok",
    monitorId: target.id,
    fetchedAt: now,
    contentMd: nextContent,
    provider: "simulator",
  };
  const applied = applyScanOutcome(state, target.id, outcome, now);
  const computed = buildDiff(prevContent, nextContent);
  const changeScore = applied.summary.changeScore ?? computed.changeScore;
  const probes = runSsrfGuardProbes();

  return {
    state: applied.state,
    outcome: {
      monitorId: target.id,
      monitorTitle: target.title,
      monitorUrl: target.url,
      at: now,
      addedLines: latest ? computed.addedLines : [],
      removedLines: latest ? computed.removedLines : [],
      changeScore,
      severity: severityFromScore(changeScore),
      summary: latest ? computed.summary : applied.summary.message,
      message: applied.summary.message,
      probes,
    },
  };
}
