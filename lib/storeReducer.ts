import { buildDiff, normalizeContent, severityFromScore, sha256Hex } from "./diff";
import { displayHost, validateMonitorUrl } from "./url";
import type {
  DiffRecord,
  MonitorRecord,
  ScanOutcome,
  ScanResultSummary,
  SnapshotRecord,
  WatchState,
} from "./types";

/**
 * Pure state transitions shared by the browser demo store (localStorage) and
 * the unit tests. Keeping them pure makes the fallback path easy to verify:
 * a fallback outcome must never mutate monitors, snapshots, or diffs.
 */

export function findLatestSnapshot(state: WatchState, monitorId: string): SnapshotRecord | null {
  const list = state.snapshots
    .filter((s) => s.monitorId === monitorId)
    .sort((a, b) => a.fetchedAt - b.fetchedAt);
  return list[list.length - 1] ?? null;
}

export interface ApplyScanResult {
  state: WatchState;
  summary: ScanResultSummary;
  monitorTitle: string;
}

export function applyScanOutcome(
  state: WatchState,
  monitorId: string,
  outcome: ScanOutcome,
  now: number = Date.now(),
): ApplyScanResult {
  const monitor = state.monitors.find((m) => m.id === monitorId);
  const monitorTitle = monitor?.title ?? "Unknown monitor";

  if (!monitor) {
    return {
      state,
      monitorTitle,
      summary: { status: "error", message: "That monitor no longer exists. Reload the page and try again." },
    };
  }

  // Graceful fallback: the live scan failed but the demo keeps working.
  // Nothing in state changes — the caller shows the pre-crawled comparison.
  if (outcome.status === "fallback") {
    return {
      state,
      monitorTitle,
      summary: { status: "fallback", reason: outcome.reason, message: outcome.message },
    };
  }
  if (outcome.status === "error") {
    return { state, monitorTitle, summary: { status: "error", message: outcome.message } };
  }

  const fetchedAt = outcome.fetchedAt || now;
  const contentMd = outcome.contentMd;
  const contentHash = sha256Hex(normalizeContent(contentMd));
  const latest = findLatestSnapshot(state, monitorId);

  // Identical content: only bump the check timestamp so the feed stays reactive.
  if (latest && latest.contentHash === contentHash) {
    const monitors = state.monitors.map((m) =>
      m.id === monitorId
        ? { ...m, status: "active" as const, lastCheckedAt: fetchedAt, lastHash: contentHash }
        : m,
    );
    return {
      state: { ...state, monitors },
      monitorTitle,
      summary: {
        status: "ok",
        unchanged: true,
        addedCount: 0,
        removedCount: 0,
        changeScore: 0,
        severity: "none",
        summary: "No changes detected.",
        message: "No changes detected — the page hash matches the last snapshot.",
      },
    };
  }

  const snapshotId = `snap-${monitorId}-${fetchedAt}`;
  const isSimulator = outcome.provider === "simulator";
  const source = isSimulator ? ("simulator" as const) : ("firecrawl" as const);
  const originLabel = isSimulator ? "Simulated scan · keyless simulator" : "Live scan · Firecrawl";
  let changeScore = 0;
  let summaryText = "Baseline snapshot saved.";
  const newDiffs: DiffRecord[] = [];
  let newSnapshots: SnapshotRecord[] = [];

  if (latest) {
    const computed = buildDiff(latest.contentMd, contentMd);
    changeScore = computed.changeScore;
    summaryText = computed.summary;
    newSnapshots = [
      {
        id: snapshotId,
        monitorId,
        contentMd,
        contentHash,
        fetchedAt,
        changeScore,
        label: `${originLabel} · ${new Date(fetchedAt).toISOString()}`,
        source,
      },
    ];
    newDiffs.push({
      id: `${snapshotId}-diff`,
      monitorId,
      fromSnapshotId: latest.id,
      toSnapshotId: snapshotId,
      addedLines: computed.addedLines,
      removedLines: computed.removedLines,
      summary: computed.summary,
      createdAt: fetchedAt,
    });
  } else {
    newSnapshots = [
      {
        id: snapshotId,
        monitorId,
        contentMd,
        contentHash,
        fetchedAt,
        changeScore: 0,
        label: `${isSimulator ? "Baseline · simulator" : "Baseline · Firecrawl"} · ${new Date(fetchedAt).toISOString()}`,
        source,
      },
    ];
  }

  const monitors = state.monitors.map((m) =>
    m.id === monitorId
      ? { ...m, status: "active" as const, lastCheckedAt: fetchedAt, lastHash: contentHash }
      : m,
  );

  const severity = severityFromScore(changeScore);
  return {
    state: {
      monitors,
      snapshots: [...state.snapshots, ...newSnapshots],
      diffs: [...state.diffs, ...newDiffs],
    },
    monitorTitle,
    summary: {
      status: "ok",
      unchanged: false,
      addedCount: newDiffs[0]?.addedLines.length ?? 0,
      removedCount: newDiffs[0]?.removedLines.length ?? 0,
      changeScore,
      severity,
      summary: summaryText,
      message: latest
        ? changeScore > 0
          ? `Change detected · score ${changeScore} (${severity})`
          : "Page re-crawled — content matches the last snapshot."
        : "Baseline snapshot saved. The next scan will diff against it.",
    },
  };
}

export interface AddMonitorResult {
  ok: boolean;
  state: WatchState;
  monitor?: MonitorRecord;
  error?: string;
}

export function addMonitorToState(
  state: WatchState,
  input: { url: string; title?: string; id?: string },
  now: number = Date.now(),
): AddMonitorResult {
  const validation = validateMonitorUrl(input.url);
  if (!validation.ok) {
    return { ok: false, state, error: validation.error };
  }
  const url = validation.url;

  const duplicate = state.monitors.some((m) => m.url === url);
  if (duplicate) {
    return { ok: false, state, error: "You are already watching this URL." };
  }

  const title = (input.title ?? "").trim() || displayHost(url);
  const monitor: MonitorRecord = {
    id: input.id ?? `local-${now.toString(36)}`,
    url,
    title: title.slice(0, 160),
    category: "Custom monitor",
    status: "pending",
    lastCheckedAt: null,
    lastHash: null,
    createdAt: now,
    provenance: "Added in this browser. Click Scan now to fetch the first baseline with Firecrawl.",
  };

  return { ok: true, state: { ...state, monitors: [...state.monitors, monitor] }, monitor };
}
