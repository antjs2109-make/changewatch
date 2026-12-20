import { describe, expect, it } from "vitest";
import { buildSeedState } from "../seed";
import { addMonitorToState, applyScanOutcome, findLatestSnapshot } from "../storeReducer";
import type { WatchState } from "../types";

function seedState(): WatchState {
  return buildSeedState();
}

describe("applyScanOutcome", () => {
  it("records a new snapshot and diff when the page changed", () => {
    const state = seedState();
    const monitorId = "seed-bizinfo-quantum";
    const before = findLatestSnapshot(state, monitorId)!;
    const changedContent = before.contentMd.replace("2025.10.20", "2025.11.05");

    const { state: next, summary } = applyScanOutcome(
      state,
      monitorId,
      { status: "ok", monitorId, fetchedAt: 1_800_000_000_000, contentMd: changedContent, provider: "firecrawl" },
      Date.now(),
    );

    const monitor = next.monitors.find((m) => m.id === monitorId)!;
    const latest = findLatestSnapshot(next, monitorId)!;
    expect(latest.id).toBe(`snap-${monitorId}-1800000000000`);
    expect(summary.status).toBe("ok");
    expect(summary.unchanged).toBe(false);
    expect(summary.changeScore).toBeGreaterThan(0);
    expect(summary.summary).toContain("Date changed: 2025.10.20 → 2025.11.05 (+16 days later)");
    expect(monitor.lastCheckedAt).toBe(1_800_000_000_000);
    expect(monitor.lastHash).toBe(latest.contentHash);
    expect(next.snapshots.length).toBe(state.snapshots.length + 1);
    expect(next.diffs.length).toBe(state.diffs.length + 1);
    expect(next.diffs[next.diffs.length - 1]).toMatchObject({
      monitorId,
      fromSnapshotId: before.id,
      toSnapshotId: latest.id,
    });
  });

  it("does not duplicate snapshots when the content is unchanged", () => {
    const state = seedState();
    const monitorId = "seed-buildbreak";
    const before = findLatestSnapshot(state, monitorId)!;

    const { state: next, summary } = applyScanOutcome(state, monitorId, {
      status: "ok",
      monitorId,
      fetchedAt: 1_800_000_000_123,
      contentMd: before.contentMd,
      provider: "firecrawl",
    });

    expect(summary.unchanged).toBe(true);
    expect(summary.changeScore).toBe(0);
    expect(next.snapshots.length).toBe(state.snapshots.length);
    expect(next.diffs.length).toBe(state.diffs.length);
    expect(next.monitors.find((m) => m.id === monitorId)!.lastCheckedAt).toBe(1_800_000_000_123);
  });

  it("leaves state untouched on fallback so the pre-crawled diff stays visible", () => {
    const state = seedState();
    const snapshot = JSON.stringify(state);
    const { state: next, summary } = applyScanOutcome(state, "seed-bizinfo-drug", {
      status: "fallback",
      monitorId: "seed-bizinfo-drug",
      reason: "no_api_key",
      message: "Live scan is not configured.",
    });
    expect(JSON.stringify(next)).toBe(snapshot);
    expect(summary).toMatchObject({ status: "fallback", reason: "no_api_key" });
  });

  it("does not mutate state on error outcome", () => {
    const state = seedState();
    const snapshot = JSON.stringify(state);
    const { state: next, summary } = applyScanOutcome(state, "seed-buildbreak", {
      status: "error",
      monitorId: "seed-buildbreak",
      message: "boom",
    });
    expect(JSON.stringify(next)).toBe(snapshot);
    expect(summary.status).toBe("error");
  });

  it("handles a monitor that does not exist", () => {
    const state = seedState();
    const { summary } = applyScanOutcome(state, "missing", {
      status: "ok",
      monitorId: "missing",
      fetchedAt: 1,
      contentMd: "x",
      provider: "firecrawl",
    });
    expect(summary.status).toBe("error");
  });

  it("creates a baseline snapshot for a newly added monitor", () => {
    const state = seedState();
    const added = addMonitorToState(state, { url: "https://example.com/notice", title: "Example notice" }, 1_700_000_000_000);
    expect(added.ok).toBe(true);
    const id = added.monitor!.id;

    const { state: next, summary } = applyScanOutcome(added.state, id, {
      status: "ok",
      monitorId: id,
      fetchedAt: 1_700_000_100_000,
      contentMd: "# Notice\nDeadline: 2027.01.01",
      provider: "firecrawl",
    });

    expect(summary.unchanged).toBe(false);
    expect(summary.message).toContain("Baseline snapshot saved");
    const latest = findLatestSnapshot(next, id)!;
    expect(latest.changeScore).toBe(0);
    expect(next.diffs.filter((d) => d.monitorId === id)).toHaveLength(0);
    expect(next.monitors.find((m) => m.id === id)!.status).toBe("active");
  });
});

describe("addMonitorToState", () => {
  it("adds a valid URL as a pending monitor with a host-derived title", () => {
    const state = seedState();
    const result = addMonitorToState(state, { url: "www.example.com/grants" }, 1_700_000_000_000);
    expect(result.ok).toBe(true);
    expect(result.monitor).toMatchObject({
      url: "https://www.example.com/grants",
      title: "example.com",
      status: "pending",
      lastCheckedAt: null,
      lastHash: null,
    });
    expect(result.state.monitors).toHaveLength(state.monitors.length + 1);
  });

  it("rejects duplicates", () => {
    const state = seedState();
    const first = addMonitorToState(state, { url: "https://buildbreak.sh/" });
    expect(first.ok).toBe(false);
    expect(first.error).toContain("already watching");
  });

  it("rejects invalid and private URLs", () => {
    const state = seedState();
    expect(addMonitorToState(state, { url: "javascript:alert(1)" }).ok).toBe(false);
    expect(addMonitorToState(state, { url: "http://localhost:3000" }).ok).toBe(false);
    expect(addMonitorToState(state, { url: "" }).ok).toBe(false);
  });
});
