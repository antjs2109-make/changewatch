import seedJson from "./seed/snapshots.json";
import { buildDiff, normalizeContent, severityFromScore, sha256Hex } from "./diff";
import type { DiffRecord, MonitorRecord, RunLogEntry, SnapshotRecord, WatchState } from "./types";

export interface SeedSnapshotInput {
  id: string;
  label: string;
  fetchedAt: string;
  derived?: boolean;
  source: string;
  contentMd: string;
}

export interface SeedMonitorInput {
  id: string;
  url: string;
  title: string;
  category: string;
  provenance: string;
  snapshots: SeedSnapshotInput[];
}

export interface SeedFile {
  capturedAt: string;
  monitors: SeedMonitorInput[];
}

export const SEED_FILE = seedJson as unknown as SeedFile;

/**
 * Turn the bundled pre-crawled snapshots into the same records Convex stores.
 * Diffs are computed with the shared deterministic diff engine, so seed scores
 * and summaries match a live scan exactly.
 */
export function buildSeedState(seed: SeedFile = SEED_FILE): WatchState {
  const monitors: MonitorRecord[] = [];
  const snapshots: SnapshotRecord[] = [];
  const diffs: DiffRecord[] = [];

  for (const m of seed.monitors) {
    const ordered = [...m.snapshots].sort((a, b) => Date.parse(a.fetchedAt) - Date.parse(b.fetchedAt));
    let prev: SnapshotRecord | null = null;

    for (const s of ordered) {
      const fetchedAt = Date.parse(s.fetchedAt);
      const contentHash = sha256Hex(normalizeContent(s.contentMd));

      if (!prev) {
        const baseline: SnapshotRecord = {
          id: s.id,
          monitorId: m.id,
          contentMd: s.contentMd,
          contentHash,
          fetchedAt,
          changeScore: 0,
          label: s.label,
          source: "seed",
          derived: Boolean(s.derived),
        };
        snapshots.push(baseline);
        prev = baseline;
        continue;
      }

      const computed = buildDiff(prev.contentMd, s.contentMd);
      const next: SnapshotRecord = {
        id: s.id,
        monitorId: m.id,
        contentMd: s.contentMd,
        contentHash,
        fetchedAt,
        changeScore: computed.changeScore,
        label: s.label,
        source: "seed",
        derived: Boolean(s.derived),
      };
      snapshots.push(next);
      diffs.push({
        id: `${s.id}-diff`,
        monitorId: m.id,
        fromSnapshotId: prev.id,
        toSnapshotId: s.id,
        addedLines: computed.addedLines,
        removedLines: computed.removedLines,
        summary: computed.summary,
        createdAt: fetchedAt,
      });
      prev = next;
    }

    const first = snapshots.find((s) => s.monitorId === m.id);
    const last = [...snapshots].reverse().find((s) => s.monitorId === m.id);
    monitors.push({
      id: m.id,
      url: m.url,
      title: m.title,
      category: m.category,
      status: "active",
      lastCheckedAt: last ? last.fetchedAt : null,
      lastHash: last ? last.contentHash : null,
      createdAt: first ? first.fetchedAt : Date.now(),
      provenance: m.provenance,
    });
  }

  return { monitors, snapshots, diffs };
}

/** Initial run-log entries that explain how the pre-crawled demo data got here. */
export function buildSeedRunLog(state: WatchState): RunLogEntry[] {
  const entries: RunLogEntry[] = [];
  for (const monitor of state.monitors) {
    const snaps = state.snapshots
      .filter((s) => s.monitorId === monitor.id)
      .sort((a, b) => a.fetchedAt - b.fetchedAt);
    const latest = snaps[snaps.length - 1];
    if (!latest) continue;
    const severity = severityFromScore(latest.changeScore);
    entries.push({
      id: `seed-run-${monitor.id}`,
      at: latest.fetchedAt,
      monitorId: monitor.id,
      monitorTitle: monitor.title,
      kind: "seed",
      status: latest.changeScore > 0 ? "changed" : "info",
      message:
        latest.changeScore > 0
          ? `Pre-crawled diff loaded · score ${latest.changeScore} (${severity}) · ${snaps.length} versions`
          : `Pre-crawled baseline loaded · ${snaps.length} versions`,
    });
  }
  return entries.sort((a, b) => a.at - b.at);
}
