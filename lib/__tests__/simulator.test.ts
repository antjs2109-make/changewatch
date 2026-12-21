import { describe, expect, it } from "vitest";
import { buildDiff } from "../diff";
import { buildSeedState } from "../seed";
import {
  kstDate,
  kstStamp,
  pickSimulatorTarget,
  runLocalSimulation,
  runSsrfGuardProbes,
  SIMULATOR_SSRF_PROBES,
  simulatePageUpdate,
} from "../simulator";
import { findLatestSnapshot } from "../storeReducer";
import type { WatchState } from "../types";

const NOW = Date.UTC(2026, 11, 21, 5, 30, 15); // 2026-12-21 14:30:15 KST

function seedState(): WatchState {
  return buildSeedState();
}

describe("runSsrfGuardProbes (keyless SSRF simulator)", () => {
  it("blocks both default internal probe URLs with private_host", () => {
    const probes = runSsrfGuardProbes();
    expect(probes).toHaveLength(2);
    expect(probes.map((p) => p.url)).toEqual([...SIMULATOR_SSRF_PROBES]);

    const [loopback, metadata] = probes;
    expect(loopback).toMatchObject({
      url: "http://127.0.0.1:8080/admin",
      host: "127.0.0.1",
      blocked: true,
      code: "private_host",
    });
    expect(loopback.rule).toContain("loopback 127.0.0.0/8");
    expect(loopback.message).toMatch(/internal|private/i);

    expect(metadata).toMatchObject({
      url: "http://169.254.169.254/latest/meta-data/",
      host: "169.254.169.254",
      blocked: true,
      code: "private_host",
    });
    expect(metadata.rule).toContain("link-local / cloud metadata");
    expect(probes.every((p) => p.blocked)).toBe(true);
  });

  it("allows public URLs and blocks other internal ranges through the real guard", () => {
    const probes = runSsrfGuardProbes([
      "https://buildbreak.sh/rules",
      "http://10.0.0.5/internal",
      "http://localhost:3000/admin",
      "http://192.168.0.10/router",
      "http://[::1]/",
    ]);
    expect(probes.map((p) => p.blocked)).toEqual([false, true, true, true, true]);
    expect(probes[0]).toMatchObject({ code: "allowed", rule: "public host" });
    expect(probes[1].rule).toContain("10.0.0.0/8");
    expect(probes[2].rule).toContain("localhost");
    expect(probes[3].rule).toContain("192.168.0.0/16");
    expect(probes[4].rule).toContain("IPv6");
  });
});

describe("kst formatting helpers", () => {
  it("converts UTC instants to KST dates and stamps", () => {
    expect(kstDate(NOW)).toBe("2026-12-21");
    expect(kstStamp(NOW)).toBe("2026-12-21 14:30:15 KST");
    // 15:30 UTC is already the next day in Seoul.
    expect(kstDate(Date.UTC(2026, 11, 21, 15, 30, 0))).toBe("2026-12-22");
  });
});

describe("simulatePageUpdate", () => {
  it("extends the deadline of the quantum grant sample by 7 days with a visible note", () => {
    const state = seedState();
    const prev = findLatestSnapshot(state, "seed-bizinfo-quantum")!.contentMd;
    const next = simulatePageUpdate(prev, NOW);

    expect(next).not.toBe(prev);
    expect(next).toContain("2025.09.15 ~ 2025.10.27");
    expect(next).not.toContain("2025.09.15 ~ 2025.10.20");
    expect(next).toContain("- 연장 안내: 신청 마감이 2025.10.27까지 7일 연장되었습니다.");
    expect(next).toContain("2026-12-21 14:30:15 KST");

    const diff = buildDiff(prev, next);
    expect(diff.addedCount).toBeGreaterThan(0);
    expect(diff.removedCount).toBeGreaterThan(0);
    expect(diff.changeScore).toBeGreaterThanOrEqual(5);
    expect(diff.summary).toContain("Date changed: 2025.10.20 → 2025.10.27 (+7 days later)");
  });

  it("produces a new diff on every repeated run", () => {
    const state = seedState();
    const prev = findLatestSnapshot(state, "seed-bizinfo-quantum")!.contentMd;
    const once = simulatePageUpdate(prev, NOW);
    const twice = simulatePageUpdate(once, NOW + 60_000);
    const thrice = simulatePageUpdate(twice, NOW + 120_000);

    expect(twice).not.toBe(once);
    expect(thrice).not.toBe(twice);
    expect(once).toContain("2025.10.27");
    expect(twice).toContain("2025.11.03");
    expect(thrice).toContain("2025.11.10");
    // The extension note is replaced, never duplicated.
    expect(once.match(/연장 안내/g)).toHaveLength(1);
    expect(twice.match(/연장 안내/g)).toHaveLength(1);
    expect(buildDiff(twice, thrice).changeScore).toBeGreaterThan(0);
  });

  it("updates the Build Break 'Page updated' date and still changes on a same-day re-run", () => {
    const state = seedState();
    const prev = findLatestSnapshot(state, "seed-buildbreak")!.contentMd;
    const once = simulatePageUpdate(prev, NOW);
    expect(once).toContain("- Page updated: 2026-12-21");
    expect(buildDiff(prev, once).addedCount).toBeGreaterThan(0);

    const again = simulatePageUpdate(once, NOW + 5_000);
    expect(again).not.toBe(once);
    expect(again).toContain("- 시뮬레이터 갱신: 2026-12-21 14:30:20 KST");
    expect(buildDiff(once, again).changeScore).toBeGreaterThan(0);
  });

  it("changes every seed monitor when simulated", () => {
    const state = seedState();
    for (const monitor of state.monitors) {
      const prev = findLatestSnapshot(state, monitor.id)!.contentMd;
      const next = simulatePageUpdate(prev, NOW);
      expect(next, monitor.id).not.toBe(prev);
      const diff = buildDiff(prev, next);
      expect(diff.addedCount, monitor.id).toBeGreaterThan(0);
      expect(diff.removedCount, monitor.id).toBeGreaterThan(0);
    }
  });

  it("falls back to an explicit simulated stamp for pages with no recognizable date line", () => {
    const prev = "# Custom page\n\n- Price: $10\n- Plan: Basic";
    const next = simulatePageUpdate(prev, NOW);
    expect(next).toContain("- 시뮬레이터 갱신: 2026-12-21 14:30:15 KST");
    expect(buildDiff(prev, next).addedCount).toBe(1);

    const again = simulatePageUpdate(next, NOW + 1_000);
    expect(again).not.toBe(next);
    expect(again.match(/시뮬레이터 갱신/g)).toHaveLength(1);
  });
});

describe("pickSimulatorTarget", () => {
  it("prefers an explicit monitor id, otherwise picks the first monitor with a snapshot", () => {
    const state = seedState();
    expect(pickSimulatorTarget(state)?.id).toBe("seed-bizinfo-quantum");
    expect(pickSimulatorTarget(state, "seed-buildbreak")?.id).toBe("seed-buildbreak");
    expect(pickSimulatorTarget(state, "does-not-exist")?.id).toBe("seed-bizinfo-quantum");
    expect(pickSimulatorTarget({ monitors: [], snapshots: [], diffs: [] })).toBeNull();
  });
});

describe("runLocalSimulation (keyless one-click flow)", () => {
  it("applies a simulator snapshot + diff and returns SSRF-blocked probes", () => {
    const state = seedState();
    const before = findLatestSnapshot(state, "seed-bizinfo-quantum")!;
    const result = runLocalSimulation(state, NOW);
    expect(result).not.toBeNull();
    const { state: next, outcome } = result!;

    // ① live diff: new snapshot + diff appended, latest snapshot is the simulated one.
    expect(next.snapshots.length).toBe(state.snapshots.length + 1);
    expect(next.diffs.length).toBe(state.diffs.length + 1);
    const latest = findLatestSnapshot(next, "seed-bizinfo-quantum")!;
    expect(latest.id).toBe(`snap-seed-bizinfo-quantum-${NOW}`);
    expect(latest.source).toBe("simulator");
    expect(latest.label).toContain("Simulated scan · keyless simulator");
    expect(latest.changeScore).toBeGreaterThan(0);
    expect(latest.contentMd).toContain("2025.09.15 ~ 2025.10.27");

    const newDiff = next.diffs[next.diffs.length - 1];
    expect(newDiff.fromSnapshotId).toBe(before.id);
    expect(newDiff.toSnapshotId).toBe(latest.id);
    expect(newDiff.addedLines.length).toBeGreaterThan(0);
    expect(newDiff.removedLines.length).toBeGreaterThan(0);
    expect(newDiff.summary).toContain("Date changed: 2025.10.20 → 2025.10.27 (+7 days later)");

    // Outcome carries what the simulator panel and run log render.
    expect(outcome).toMatchObject({
      monitorId: "seed-bizinfo-quantum",
      monitorUrl: state.monitors[0].url,
      at: NOW,
      changeScore: latest.changeScore,
    });
    expect(outcome.addedLines).toEqual(newDiff.addedLines);
    expect(outcome.removedLines).toEqual(newDiff.removedLines);
    expect(outcome.severity).toBe(latest.changeScore >= 50 ? "high" : latest.changeScore >= 20 ? "medium" : "low");
    expect(outcome.probes).toHaveLength(2);
    expect(outcome.probes.every((p) => p.blocked && p.code === "private_host")).toBe(true);

    // ② pure reducer: the original state object is never mutated.
    expect(state.snapshots.length).toBe(6);
    expect(state.diffs.length).toBe(3);
    expect(findLatestSnapshot(state, "seed-bizinfo-quantum")!.source).toBe("seed");

    // Monitor bookkeeping updated, other monitors untouched.
    const monitor = next.monitors.find((m) => m.id === "seed-bizinfo-quantum")!;
    expect(monitor.lastCheckedAt).toBe(NOW);
    expect(monitor.lastHash).toBe(latest.contentHash);
    expect(next.monitors.filter((m) => m.id !== "seed-bizinfo-quantum")).toEqual(
      state.monitors.filter((m) => m.id !== "seed-bizinfo-quantum"),
    );
  });

  it("can simulate a second click and a chosen monitor", () => {
    const first = runLocalSimulation(seedState(), NOW)!;
    const second = runLocalSimulation(first.state, NOW + 60_000)!;
    expect(second.state.snapshots.length).toBe(first.state.snapshots.length + 1);
    expect(second.outcome.addedLines.join("\n")).toContain("2025.11.03");
    expect(second.outcome.changeScore).toBeGreaterThan(0);

    const buildbreak = runLocalSimulation(seedState(), NOW, "seed-buildbreak")!;
    expect(buildbreak.outcome.monitorId).toBe("seed-buildbreak");
    const latest = findLatestSnapshot(buildbreak.state, "seed-buildbreak")!;
    expect(latest.source).toBe("simulator");
    expect(latest.contentMd).toContain("- Page updated: 2026-12-21");
  });

  it("returns null when there are no monitors to simulate", () => {
    expect(runLocalSimulation({ monitors: [], snapshots: [], diffs: [] }, NOW)).toBeNull();
  });
});
