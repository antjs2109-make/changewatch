import { describe, expect, it } from "vitest";
import {
  buildDiff,
  buildUnifiedHunks,
  collectChanges,
  diffLines,
  extractDates,
  normalizeContent,
  scoreChange,
  severityFromScore,
  sha256Hex,
  summarizeChange,
} from "../diff";

describe("sha256Hex", () => {
  it("matches known SHA-256 vectors", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("hashes UTF-8 text deterministically", () => {
    const a = sha256Hex("마감일 연장 공고");
    const b = sha256Hex("마감일 연장 공고");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("normalizeContent", () => {
  it("unifies newlines, strips trailing spaces, collapses blank runs", () => {
    const input = "a  \r\n\r\n\r\n\r\nb\t\r\n";
    expect(normalizeContent(input)).toBe("a\n\nb");
  });

  it("trims leading and trailing whitespace", () => {
    expect(normalizeContent("\n\nhello\n\n")).toBe("hello");
  });
});

describe("diffLines", () => {
  it("marks everything as same for identical content", () => {
    const ops = diffLines("# Title\nline 1\nline 2", "# Title\nline 1\nline 2");
    expect(ops.every((op) => op.type === "same")).toBe(true);
    expect(ops).toHaveLength(3);
  });

  it("detects an added line with afterLine set", () => {
    const ops = diffLines("a\nb", "a\nb\nc");
    expect(ops.filter((op) => op.type === "add")).toEqual([
      { type: "add", text: "c", beforeLine: null, afterLine: 3 },
    ]);
  });

  it("detects a removed line with beforeLine set", () => {
    const ops = diffLines("a\nb\nc", "a\nc");
    expect(ops.filter((op) => op.type === "del")).toEqual([
      { type: "del", text: "b", beforeLine: 2, afterLine: null },
    ]);
  });

  it("represents a modified line as one removal plus one addition", () => {
    const ops = diffLines("deadline: 2025.10.10", "deadline: 2025.10.20");
    const stats = collectChanges(ops);
    expect(stats.removedLines).toEqual(["deadline: 2025.10.10"]);
    expect(stats.addedLines).toEqual(["deadline: 2025.10.20"]);
    expect(stats.unchangedCount).toBe(0);
  });

  it("keeps line numbers accurate around a middle change", () => {
    const before = "one\ntwo\nthree\nfour";
    const after = "one\ntwo\nTHREE\nfour";
    const ops = diffLines(before, after);
    const lastSame = ops[ops.length - 1];
    expect(lastSame).toEqual({ type: "same", text: "four", beforeLine: 4, afterLine: 4 });
  });
});

describe("scoreChange", () => {
  it("returns 0 when nothing changed", () => {
    const ops = diffLines("a\nb", "a\nb");
    expect(scoreChange(collectChanges(ops))).toBe(0);
    expect(severityFromScore(0)).toBe("none");
  });

  it("gives a higher score to a deadline change than to a typo fix", () => {
    const base = ["Welcome to our grant portal.", "Applications open on Monday.", "Read the guide carefully.", "Contact the office for help.", "Results are posted online.", "Thank you for your interest."];
    const typoLines = [...base];
    typoLines[0] = "Welcome to our grant protal.";
    const deadlineLines = [...base];
    deadlineLines[1] = "Applications close on 2025.10.20.";

    const typo = collectChanges(diffLines(base.join("\n"), typoLines.join("\n")));
    const deadline = collectChanges(diffLines(["Applications open on Monday.", ...base.slice(1)].join("\n"), deadlineLines.join("\n")));
    expect(scoreChange(deadline)).toBeGreaterThan(scoreChange(typo));
  });

  it("always returns an integer between 0 and 100", () => {
    const huge = collectChanges(diffLines("", Array.from({ length: 50 }, (_, i) => `신청기간 마감일 라인 ${i}`).join("\n")));
    const score = scoreChange(huge);
    expect(Number.isInteger(score)).toBe(true);
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
  });

  it("maps scores to severity thresholds", () => {
    expect(severityFromScore(0)).toBe("none");
    expect(severityFromScore(1)).toBe("low");
    expect(severityFromScore(19)).toBe("low");
    expect(severityFromScore(20)).toBe("medium");
    expect(severityFromScore(49)).toBe("medium");
    expect(severityFromScore(50)).toBe("high");
    expect(severityFromScore(100)).toBe("high");
  });
});

describe("summarizeChange", () => {
  it("reports no changes for identical content", () => {
    const ops = diffLines("same", "same");
    expect(summarizeChange(ops)).toBe("No changes detected.");
  });

  it("describes a title update and a +10 day deadline move", () => {
    const before = "# 사업 수요처 모집 공고\n\n- 신청기간: 2025.09.15 ~ 2025.10.10\n- 분야: 기술";
    const after = "# 사업 수요처 모집 연장 공고\n\n- 신청기간: 2025.09.15 ~ 2025.10.20\n- 분야: 기술";
    const summary = summarizeChange(diffLines(before, after));
    expect(summary).toContain("Title updated");
    expect(summary).toContain("연장");
    expect(summary).toContain("Date changed: 2025.10.10 → 2025.10.20 (+10 days later)");
    expect(summary).toContain("2 lines added, 2 lines removed");
  });

  it("reports earlier dates and single-day wording", () => {
    const before = "# T\n- Page updated: 2026-12-20\n- x";
    const after = "# T\n- Page updated: 2026-12-18\n- x";
    const summary = summarizeChange(diffLines(before, after));
    expect(summary).toContain("Date changed: 2026.12.20 → 2026.12.18 (2 days earlier)");
  });

  it("falls back to line counts when no dates or titles changed", () => {
    const summary = summarizeChange(diffLines("a\nb\nc", "a\nb\nc\nd"));
    expect(summary).toBe("1 line added, 0 lines removed");
  });
});

describe("extractDates", () => {
  it("extracts dot, dash, and slash dates without duplicates", () => {
    const dates = extractDates("2025.09.15 ~ 2025-10-20 and 2025/10/20 again 2025.10.20");
    expect(dates.map((d) => d.iso)).toEqual(["2025-09-15", "2025-10-20"]);
  });
});

describe("buildDiff", () => {
  it("returns a complete diff result with a 64-char content hash", () => {
    const result = buildDiff("a\nb", "a\nb\n마감일: 2025.10.20");
    expect(result.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(result.addedCount).toBe(1);
    expect(result.changeScore).toBeGreaterThan(0);
    expect(result.summary).toContain("1 line added");
    expect(result.ops.length).toBe(3);
  });
});

describe("buildUnifiedHunks", () => {
  it("collapses long unchanged runs and keeps context around changes", () => {
    const before = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
    const after = [...before];
    after[14] = "line 15 CHANGED";
    const ops = diffLines(before.join("\n"), after.join("\n"));
    const hunks = buildUnifiedHunks(ops, 2);

    expect(hunks).toHaveLength(1);
    const texts = hunks[0].lines.map((l) => l.text);
    expect(texts).toContain("line 13");
    expect(texts).toContain("line 17");
    expect(texts).not.toContain("line 1");
    expect(hunks[0].skippedBefore).toBe(12);
  });

  it("returns no hunks for identical content", () => {
    const ops = diffLines("same\nsame", "same\nsame");
    expect(buildUnifiedHunks(ops)).toEqual([]);
  });
});
