/**
 * Deterministic, dependency-free line diff + change scoring + summary.
 * Shared by the browser demo store, the Next.js scan route, unit tests,
 * and the Convex `scanUrl` action — so the same change always gets the same
 * score and summary everywhere.
 */

export type Severity = "none" | "low" | "medium" | "high";

export type DiffOpType = "same" | "add" | "del";

export interface DiffOp {
  type: DiffOpType;
  text: string;
  beforeLine: number | null;
  afterLine: number | null;
}

export interface ChangeStats {
  addedLines: string[];
  removedLines: string[];
  addedCount: number;
  removedCount: number;
  unchangedCount: number;
}

export interface DiffResult extends ChangeStats {
  contentHash: string;
  changeScore: number;
  severity: Severity;
  summary: string;
  ops: DiffOp[];
}

/* -------------------------------------------------------------------------- */
/* SHA-256 (pure TypeScript, works in browser, Node, and Convex V8 runtime)  */
/* -------------------------------------------------------------------------- */

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/** Deterministic SHA-256 hex digest of a UTF-8 string. */
export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const data = new Uint8Array(paddedLen);
  data.set(bytes);
  data[bytes.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(paddedLen - 4, bitLen >>> 0);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = H[0];
    let b = H[1];
    let c = H[2];
    let d = H[3];
    let e = H[4];
    let f = H[5];
    let g = H[6];
    let h = H[7];
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H)
    .map((x) => x.toString(16).padStart(8, "0"))
    .join("");
}

/* -------------------------------------------------------------------------- */
/* Normalization + line diff                                                  */
/* -------------------------------------------------------------------------- */

/** Normalize markdown: unify newlines, strip trailing spaces, collapse blank runs. */
export function normalizeContent(md: string): string {
  return md
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function splitLines(md: string): string[] {
  const normalized = normalizeContent(md);
  return normalized ? normalized.split("\n") : [];
}

const MAX_DP_CELLS = 4_000_000;

function lcsOps(a: string[], aStart: number, b: string[], bStart: number): DiffOp[] {
  const n = a.length;
  const m = b.length;
  if (n === 0) {
    return b.map((text, j) => ({ type: "add", text, beforeLine: null, afterLine: bStart + j + 1 }));
  }
  if (m === 0) {
    return a.map((text, i) => ({ type: "del", text, beforeLine: aStart + i + 1, afterLine: null }));
  }

  // Very large documents: O(n*m) DP is too big — fall back to a multiset pass.
  if (n * m > MAX_DP_CELLS) {
    const counts = new Map<string, number>();
    for (const line of b) counts.set(line, (counts.get(line) ?? 0) + 1);
    const ops: DiffOp[] = [];
    let j = 0;
    for (let i = 0; i < n; i++) {
      const remaining = counts.get(a[i]) ?? 0;
      if (remaining > 0) {
        // skip ahead in b until the matching line to keep rough ordering
        while (j < m && b[j] !== a[i]) {
          ops.push({ type: "add", text: b[j], beforeLine: null, afterLine: bStart + j + 1 });
          j++;
        }
        counts.set(a[i], remaining - 1);
        if (j < m) {
          ops.push({ type: "same", text: a[i], beforeLine: aStart + i + 1, afterLine: bStart + j + 1 });
          j++;
        } else {
          ops.push({ type: "del", text: a[i], beforeLine: aStart + i + 1, afterLine: null });
        }
      } else {
        ops.push({ type: "del", text: a[i], beforeLine: aStart + i + 1, afterLine: null });
      }
    }
    while (j < m) {
      ops.push({ type: "add", text: b[j], beforeLine: null, afterLine: bStart + j + 1 });
      j++;
    }
    return ops;
  }

  const width = m + 1;
  const dp = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * width + j] =
        a[i] === b[j]
          ? dp[(i + 1) * width + (j + 1)] + 1
          : Math.max(dp[(i + 1) * width + j], dp[i * width + (j + 1)]);
    }
  }

  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: "same", text: a[i], beforeLine: aStart + i + 1, afterLine: bStart + j + 1 });
      i++;
      j++;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
      ops.push({ type: "del", text: a[i], beforeLine: aStart + i + 1, afterLine: null });
      i++;
    } else {
      ops.push({ type: "add", text: b[j], beforeLine: null, afterLine: bStart + j + 1 });
      j++;
    }
  }
  while (i < n) {
    ops.push({ type: "del", text: a[i], beforeLine: aStart + i + 1, afterLine: null });
    i++;
  }
  while (j < m) {
    ops.push({ type: "add", text: b[j], beforeLine: null, afterLine: bStart + j + 1 });
    j++;
  }
  return ops;
}

/** Line-level diff with common prefix/suffix trimming for speed. */
export function diffLines(before: string | string[], after: string | string[]): DiffOp[] {
  const a = Array.isArray(before) ? before : splitLines(before);
  const b = Array.isArray(after) ? after : splitLines(after);

  let start = 0;
  const maxStart = Math.min(a.length, b.length);
  while (start < maxStart && a[start] === b[start]) start++;

  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const ops: DiffOp[] = [];
  for (let i = 0; i < start; i++) {
    ops.push({ type: "same", text: a[i], beforeLine: i + 1, afterLine: i + 1 });
  }
  ops.push(...lcsOps(a.slice(start, endA), start, b.slice(start, endB), start));
  for (let i = endA, j = endB; i < a.length; i++, j++) {
    ops.push({ type: "same", text: a[i], beforeLine: i + 1, afterLine: j + 1 });
  }
  return ops;
}

export function collectChanges(ops: DiffOp[]): ChangeStats {
  const addedLines: string[] = [];
  const removedLines: string[] = [];
  let unchangedCount = 0;
  for (const op of ops) {
    if (op.type === "add") {
      // Blank lines are structural noise, not a change worth reporting.
      if (op.text.trim() !== "") addedLines.push(op.text);
    } else if (op.type === "del") {
      if (op.text.trim() !== "") removedLines.push(op.text);
    } else {
      unchangedCount++;
    }
  }
  return {
    addedLines,
    removedLines,
    addedCount: addedLines.length,
    removedCount: removedLines.length,
    unchangedCount,
  };
}

/* -------------------------------------------------------------------------- */
/* Scoring + severity                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Lines that usually mean a material change for someone tracking a grant,
 * policy, pricing, or competitor page. A single keyword hit boosts the score
 * because a one-line deadline move matters more than a typo fix.
 */
export const CRITICAL_PATTERN =
  /(deadline|closing date|due date|extended|extension|eligibility|requirement|prize|award|budget|pricing|schedule|마감|신청기간|접수기간|모집기간|연장|변경|정정|취소|마감일|기한|자격|요건|지원대상|지원기간|지원내용|예산|금액|상금|시상|일정)/i;

/** 0–100 change score: changed-line ratio plus a boost for critical lines. */
export function scoreChange(stats: ChangeStats): number {
  const changed = stats.addedCount + stats.removedCount;
  if (changed === 0) return 0;
  const total = changed + stats.unchangedCount;
  const base = total > 0 ? (changed / total) * 100 : 0;
  const criticalHits = [...stats.addedLines, ...stats.removedLines].filter((line) =>
    CRITICAL_PATTERN.test(line),
  ).length;
  const boost = Math.min(40, criticalHits * 10);
  return Math.min(100, Math.max(5, Math.round(base + boost)));
}

export function severityFromScore(score: number): Severity {
  if (score >= 50) return "high";
  if (score >= 20) return "medium";
  if (score > 0) return "low";
  return "none";
}

/* -------------------------------------------------------------------------- */
/* Deterministic summary                                                      */
/* -------------------------------------------------------------------------- */

interface DateToken {
  raw: string;
  iso: string;
  time: number;
}

const DATE_RE = /(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/g;

export function extractDates(text: string): DateToken[] {
  const out: DateToken[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(DATE_RE)) {
    const y = Number(match[1]);
    const mo = Number(match[2]);
    const d = Number(match[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) continue;
    const iso = `${match[1]}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (seen.has(iso)) continue;
    seen.add(iso);
    out.push({ raw: match[0], iso, time: Date.UTC(y, mo - 1, d) });
  }
  return out;
}

function daysBetween(a: DateToken, b: DateToken): number {
  return Math.round((b.time - a.time) / 86_400_000);
}

function clip(text: string, max = 88): string {
  const clean = text.replace(/^#+\s*/, "").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function firstHeading(lines: string[]): string | null {
  for (const line of lines) {
    if (/^#{1,3}\s+/.test(line)) return line;
  }
  return null;
}

/**
 * Plain-language one-line summary built from the diff itself — no LLM needed.
 * Example: "Title updated: “…” → “…” · Date changed: 2025.10.10 → 2025.10.20
 * (+10 days later) · 4 lines added, 3 lines removed"
 */
export function summarizeChange(ops: DiffOp[]): string {
  const stats = collectChanges(ops);
  if (stats.addedCount + stats.removedCount === 0) return "No changes detected.";

  const parts: string[] = [];

  const oldHeading = firstHeading(stats.removedLines);
  const newHeading = firstHeading(stats.addedLines);
  if (oldHeading && newHeading && oldHeading !== newHeading) {
    parts.push(`Title updated: “${clip(oldHeading)}” → “${clip(newHeading)}”`);
  }

  const oldDates = extractDates(stats.removedLines.join("\n"));
  const newDates = extractDates(stats.addedLines.join("\n"));
  const oldSet = new Set(oldDates.map((d) => d.iso));
  const newSet = new Set(newDates.map((d) => d.iso));
  const removedOnly = oldDates.filter((d) => !newSet.has(d.iso));
  const addedOnly = newDates.filter((d) => !oldSet.has(d.iso));

  const pairs = Math.min(removedOnly.length, addedOnly.length);
  for (let i = 0; i < pairs; i++) {
    const from = removedOnly[i];
    const to = addedOnly[i];
    const delta = daysBetween(from, to);
    let suffix = "";
    if (delta > 0) suffix = ` (+${delta} day${delta === 1 ? "" : "s"} later)`;
    else if (delta < 0) suffix = ` (${Math.abs(delta)} day${Math.abs(delta) === 1 ? "" : "s"} earlier)`;
    parts.push(`Date changed: ${from.iso.replaceAll("-", ".")} → ${to.iso.replaceAll("-", ".")}${suffix}`);
  }
  if (addedOnly.length > pairs) {
    parts.push(`New date: ${addedOnly[pairs].iso.replaceAll("-", ".")}`);
  }

  parts.push(
    `${stats.addedCount} line${stats.addedCount === 1 ? "" : "s"} added, ${stats.removedCount} line${
      stats.removedCount === 1 ? "" : "s"
    } removed`,
  );

  return parts.join(" · ");
}

/** Convenience: the full deterministic change analysis for two markdown documents. */
export function buildDiff(beforeMd: string, afterMd: string): DiffResult {
  const ops = diffLines(beforeMd, afterMd);
  const stats = collectChanges(ops);
  const changeScore = scoreChange(stats);
  return {
    contentHash: sha256Hex(normalizeContent(afterMd)),
    ...stats,
    changeScore,
    severity: severityFromScore(changeScore),
    summary: summarizeChange(ops),
    ops,
  };
}

/* -------------------------------------------------------------------------- */
/* Unified hunks for the Diff Inspector UI                                    */
/* -------------------------------------------------------------------------- */

export interface DiffHunk {
  skippedBefore: number;
  lines: DiffOp[];
}

/** Collapse long unchanged runs so the inspector shows only relevant context. */
export function buildUnifiedHunks(ops: DiffOp[], context = 2): DiffHunk[] {
  const keep = new Array<boolean>(ops.length).fill(false);
  for (let i = 0; i < ops.length; i++) {
    if (ops[i].type === "same") continue;
    const from = Math.max(0, i - context);
    const to = Math.min(ops.length - 1, i + context);
    for (let k = from; k <= to; k++) keep[k] = true;
  }

  const hunks: DiffHunk[] = [];
  let i = 0;
  let cursor = 0; // index right after the previous hunk
  while (i < ops.length) {
    if (!keep[i]) {
      i++;
      continue;
    }
    const start = i;
    const lines: DiffOp[] = [];
    while (i < ops.length && keep[i]) {
      lines.push(ops[i]);
      i++;
    }
    hunks.push({ skippedBefore: start - cursor, lines });
    cursor = i;
  }
  return hunks;
}
