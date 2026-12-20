import type { WatchState, WatchView, MonitorView, SnapshotRecord, DiffRecord } from "./types";

/** Group records into per-monitor views (snapshots and diffs ascending by time). */
export function buildMonitorView(state: WatchState, monitorId: string): MonitorView | null {
  const monitor = state.monitors.find((m) => m.id === monitorId);
  if (!monitor) return null;

  const snapshots = state.snapshots
    .filter((s) => s.monitorId === monitorId)
    .sort((a, b) => a.fetchedAt - b.fetchedAt);
  const diffs = state.diffs
    .filter((d) => d.monitorId === monitorId)
    .sort((a, b) => a.createdAt - b.createdAt);

  const latestSnapshot: SnapshotRecord | null = snapshots[snapshots.length - 1] ?? null;
  const latestDiff: DiffRecord | null = latestSnapshot
    ? [...diffs].reverse().find((d) => d.toSnapshotId === latestSnapshot.id) ?? null
    : null;

  return { ...monitor, snapshots, diffs, latestSnapshot, latestDiff };
}

export function buildViews(state: WatchState, source: WatchView["source"], loading = false): WatchView {
  return {
    source,
    loading,
    monitors: state.monitors
      .map((m) => buildMonitorView(state, m.id))
      .filter((v): v is MonitorView => v !== null),
  };
}
