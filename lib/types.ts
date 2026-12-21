import type { Severity } from "./diff";

export type MonitorStatus = "active" | "pending" | "paused" | "error";

export type SnapshotSource = "seed" | "firecrawl" | "fallback" | "simulator";

export interface MonitorRecord {
  id: string;
  url: string;
  title: string;
  category?: string;
  status: MonitorStatus;
  lastCheckedAt: number | null;
  lastHash: string | null;
  createdAt: number;
  /** Honest provenance note shown in the UI (what was captured vs. illustrative). */
  provenance?: string;
}

export interface SnapshotRecord {
  id: string;
  monitorId: string;
  contentMd: string;
  contentHash: string;
  fetchedAt: number;
  /** 0 for the first/baseline snapshot; the deterministic change score afterwards. */
  changeScore: number;
  label?: string;
  source: SnapshotSource;
  /** True when this snapshot is an illustrative reconstruction, not a live capture. */
  derived?: boolean;
}

export interface DiffRecord {
  id: string;
  monitorId: string;
  fromSnapshotId: string;
  toSnapshotId: string;
  addedLines: string[];
  removedLines: string[];
  summary: string;
  createdAt: number;
}

export interface WatchState {
  monitors: MonitorRecord[];
  snapshots: SnapshotRecord[];
  diffs: DiffRecord[];
}

/* ------------------------------ Scan outcomes ----------------------------- */

export type ScanFailureCodeLike =
  | "no_api_key"
  | "invalid_url"
  | "unauthorized"
  | "credits_exhausted"
  | "rate_limited"
  | "blocked"
  | "timeout"
  | "network"
  | "upstream";

export interface ScanOkOutcome {
  status: "ok";
  monitorId: string;
  fetchedAt: number;
  contentMd: string;
  /** "simulator" = keyless live-diff simulation (no Firecrawl key used). */
  provider: "firecrawl" | "simulator";
}

export interface ScanFallbackOutcome {
  status: "fallback";
  monitorId: string;
  reason: ScanFailureCodeLike;
  message: string;
}

export interface ScanErrorOutcome {
  status: "error";
  monitorId: string;
  message: string;
}

export type ScanOutcome = ScanOkOutcome | ScanFallbackOutcome | ScanErrorOutcome;

export interface ScanResultSummary {
  status: "ok" | "fallback" | "error";
  message: string;
  unchanged?: boolean;
  addedCount?: number;
  removedCount?: number;
  changeScore?: number;
  severity?: Severity;
  summary?: string;
  reason?: ScanFailureCodeLike;
}

/* ------------------------------- Run log ---------------------------------- */

export interface RunLogEntry {
  id: string;
  at: number;
  monitorId: string | null;
  monitorTitle: string;
  kind: "seed" | "scan" | "add" | "system" | "simulator";
  status: "ok" | "changed" | "unchanged" | "fallback" | "error" | "info" | "blocked";
  message: string;
}

/* --------------------------------- Views ---------------------------------- */

export interface MonitorView extends MonitorRecord {
  snapshots: SnapshotRecord[]; // ascending by fetchedAt
  diffs: DiffRecord[]; // ascending by createdAt
  latestSnapshot: SnapshotRecord | null;
  latestDiff: DiffRecord | null;
}

export interface WatchView {
  monitors: MonitorView[];
  source: "seed" | "convex" | "local";
  loading?: boolean;
}

/* --------------------------- App-level handlers --------------------------- */

export type ScanHandler = (monitorId: string) => Promise<ScanResultSummary>;

export interface AddMonitorHandlerResult {
  ok: boolean;
  error?: string;
  id?: string;
  title?: string;
  url?: string;
}

export type AddMonitorHandler = (input: { url: string; title?: string }) => Promise<AddMonitorHandlerResult>;
