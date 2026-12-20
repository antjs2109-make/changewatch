import { describe, expect, it } from "vitest";
import { buildDiff, severityFromScore } from "../diff";
import { buildSeedRunLog, buildSeedState, SEED_FILE } from "../seed";

describe("bundled pre-crawled seed data", () => {
  const state = buildSeedState();

  it("contains 3 seeded monitors with 2 snapshots and 1 diff each", () => {
    expect(SEED_FILE.monitors).toHaveLength(3);
    expect(state.monitors).toHaveLength(3);
    for (const m of state.monitors) {
      const snaps = state.snapshots.filter((s) => s.monitorId === m.id);
      const diffs = state.diffs.filter((d) => d.monitorId === m.id);
      expect(snaps).toHaveLength(2);
      expect(diffs).toHaveLength(1);
      expect(m.status).toBe("active");
      expect(m.lastHash).toBe(snaps[1].contentHash);
      expect(m.lastCheckedAt).toBe(snaps[1].fetchedAt);
      expect(m.provenance).toBeTruthy();
    }
  });

  it("is deterministic across calls", () => {
    expect(buildSeedState()).toEqual(buildSeedState());
  });

  it("computes non-empty diffs and matches buildDiff exactly", () => {
    for (const m of state.monitors) {
      const snaps = state.snapshots
        .filter((s) => s.monitorId === m.id)
        .sort((a, b) => a.fetchedAt - b.fetchedAt);
      const diff = state.diffs.find((d) => d.monitorId === m.id)!;
      const recomputed = buildDiff(snaps[0].contentMd, snaps[1].contentMd);
      expect(diff.addedLines.length).toBeGreaterThan(0);
      expect(diff.removedLines.length).toBeGreaterThan(0);
      expect(diff.addedLines).toEqual(recomputed.addedLines);
      expect(diff.removedLines).toEqual(recomputed.removedLines);
      expect(diff.summary).toBe(recomputed.summary);
      expect(snaps[1].changeScore).toBe(recomputed.changeScore);
      expect(snaps[1].changeScore).toBeGreaterThanOrEqual(5);
      expect(snaps[1].changeScore).toBeLessThanOrEqual(100);
      expect(snaps[0].changeScore).toBe(0);
      expect(snaps[0].contentHash).toMatch(/^[0-9a-f]{64}$/);
      expect(snaps[1].contentHash).toMatch(/^[0-9a-f]{64}$/);
      expect(snaps[0].contentHash).not.toBe(snaps[1].contentHash);
    }
  });

  it("keeps honest provenance flags (illustrative before, captured after)", () => {
    for (const m of state.monitors) {
      const snaps = state.snapshots
        .filter((s) => s.monitorId === m.id)
        .sort((a, b) => a.fetchedAt - b.fetchedAt);
      expect(snaps[0].derived).toBe(true);
      expect(snaps[1].derived).toBe(false);
      expect(snaps[0].label).toContain("Before");
      expect(snaps[1].label).toContain("After");
    }
  });

  it("captures the quantum grant deadline extension fact in the summary", () => {
    const diff = state.diffs.find((d) => d.monitorId === "seed-bizinfo-quantum")!;
    expect(diff.removedLines.join("\n")).toContain("2025.10.10");
    expect(diff.addedLines.join("\n")).toContain("2025.10.20");
    expect(diff.addedLines.join("\n")).toContain("연장");
    expect(diff.summary).toContain("Date changed: 2025.10.10 → 2025.10.20 (+10 days later)");
    expect(diff.summary).toContain("Title updated");
  });

  it("captures the drug grant deadline + inquiry changes", () => {
    const diff = state.diffs.find((d) => d.monitorId === "seed-bizinfo-drug")!;
    expect(diff.summary).toContain("Date changed: 2027.01.12 → 2027.01.14 (+2 days later)");
    expect(diff.addedLines.join("\n")).toContain("문의처");
  });

  it("captures the Build Break prize and participant credits update", () => {
    const diff = state.diffs.find((d) => d.monitorId === "seed-buildbreak")!;
    expect(diff.addedLines.join("\n")).toContain("Firecrawl: 3 months of the Standard plan");
    expect(diff.removedLines.join("\n")).toContain("Only Daytona is providing credits");
    expect(diff.addedLines.join("\n")).toContain("Only Daytona and Anchor Browser are providing credits");
    expect(diff.summary).toContain("Date changed: 2026.12.18 → 2026.12.20 (+2 days later)");
  });

  it("never embeds email addresses or secrets in seed markdown", () => {
    for (const s of state.snapshots) {
      expect(s.contentMd).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    }
  });

  it("spans at least two severity levels for a realistic mixed feed", () => {
    const levels = new Set(
      state.monitors.map((m) => severityFromScore(state.snapshots.filter((s) => s.monitorId === m.id)[1].changeScore)),
    );
    expect(levels.size).toBeGreaterThanOrEqual(2);
  });

  it("builds one seeded run-log entry per monitor, sorted by time", () => {
    const runs = buildSeedRunLog(state);
    expect(runs).toHaveLength(3);
    expect(runs.every((r) => r.kind === "seed")).toBe(true);
    expect(runs[0].at).toBeLessThanOrEqual(runs[1].at);
    expect(runs[1].at).toBeLessThanOrEqual(runs[2].at);
  });
});
