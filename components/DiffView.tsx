"use client";

import { useMemo } from "react";
import { buildDiff, buildUnifiedHunks, type DiffOp } from "@/lib/diff";
import type { DiffRecord, SnapshotRecord } from "@/lib/types";

interface DiffViewProps {
  diff: DiffRecord;
  before: SnapshotRecord;
  after: SnapshotRecord;
}

function LineRow({ op }: { op: DiffOp }) {
  const isAdd = op.type === "add";
  const isDel = op.type === "del";
  const rowClass = isAdd
    ? "bg-emerald-500/[0.09] text-emerald-100"
    : isDel
      ? "bg-rose-500/[0.10] text-rose-100"
      : "text-slate-400";
  const sign = isAdd ? "+" : isDel ? "−" : " ";
  const signClass = isAdd ? "text-emerald-400" : isDel ? "text-rose-400" : "text-slate-600";

  return (
    <div className={`flex items-start gap-2 px-3 py-[3px] font-mono text-[11.5px] leading-relaxed ${rowClass}`}>
      <span className="w-8 shrink-0 select-none text-right text-[10px] leading-[1.7] text-slate-600">
        {op.beforeLine ?? ""}
      </span>
      <span className="w-8 shrink-0 select-none text-right text-[10px] leading-[1.7] text-slate-600">
        {op.afterLine ?? ""}
      </span>
      <span className={`w-3 shrink-0 select-none text-center font-semibold ${signClass}`}>{sign}</span>
      <span className="min-w-0 whitespace-pre-wrap break-words">{op.text === "" ? "\u00A0" : op.text}</span>
    </div>
  );
}

export function DiffView({ diff, before, after }: DiffViewProps) {
  const { hunks } = useMemo(() => {
    const computed = buildDiff(before.contentMd, after.contentMd);
    return { hunks: buildUnifiedHunks(computed.ops, 2) };
  }, [before.contentMd, after.contentMd]);

  const removed = diff.removedLines;
  const added = diff.addedLines;

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-300/80">
            What changed
          </span>
          <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 font-mono text-[11px] text-emerald-200">
            +{diff.addedLines.length} added
          </span>
          <span className="rounded-full bg-rose-400/15 px-2 py-0.5 font-mono text-[11px] text-rose-200">
            −{diff.removedLines.length} removed
          </span>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-slate-100">{diff.summary}</p>
      </div>

      {/* Removed / added exact lines */}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-rose-400/20 bg-rose-400/[0.04]">
          <div className="flex items-center justify-between border-b border-rose-400/15 px-3 py-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-300">
              Removed lines
            </span>
            <span className="font-mono text-[11px] text-rose-300/80">{removed.length}</span>
          </div>
          {removed.length === 0 ? (
            <p className="px-3 py-3 text-xs text-slate-500">Nothing was removed.</p>
          ) : (
            <ul className="diff-scroll max-h-[300px] divide-y divide-rose-400/10 overflow-y-auto">
              {removed.map((line, i) => (
                <li key={`${i}-${line}`} className="flex gap-2 px-3 py-1.5 font-mono text-[11.5px] leading-relaxed text-rose-100">
                  <span className="shrink-0 select-none text-rose-400">−</span>
                  <span className="min-w-0 whitespace-pre-wrap break-words">{line}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.04]">
          <div className="flex items-center justify-between border-b border-emerald-400/15 px-3 py-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
              Added lines
            </span>
            <span className="font-mono text-[11px] text-emerald-300/80">{added.length}</span>
          </div>
          {added.length === 0 ? (
            <p className="px-3 py-3 text-xs text-slate-500">Nothing was added.</p>
          ) : (
            <ul className="diff-scroll max-h-[300px] divide-y divide-emerald-400/10 overflow-y-auto">
              {added.map((line, i) => (
                <li key={`${i}-${line}`} className="flex gap-2 px-3 py-1.5 font-mono text-[11.5px] leading-relaxed text-emerald-100">
                  <span className="shrink-0 select-none text-emerald-400">+</span>
                  <span className="min-w-0 whitespace-pre-wrap break-words">{line}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Unified diff with context */}
      <div className="overflow-hidden rounded-xl border border-white/10 bg-slate-950/60">
        <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Unified diff · before → after (2 lines of context)
          </span>
          <span className="hidden font-mono text-[10px] text-slate-500 sm:inline">line · line · sign</span>
        </div>
        <div className="diff-scroll max-h-[520px] overflow-y-auto py-2">
          {hunks.length === 0 ? (
            <p className="px-3 py-4 text-xs text-slate-500">No line-level differences.</p>
          ) : (
            hunks.map((hunk, hi) => (
              <div key={hi}>
                {hunk.skippedBefore > 0 && (
                  <div className="px-3 py-1 font-mono text-[10.5px] text-slate-600">
                    ⋯ {hunk.skippedBefore} unchanged line{hunk.skippedBefore === 1 ? "" : "s"}
                  </div>
                )}
                {hunk.lines.map((op, i) => (
                  <LineRow key={`${hi}-${i}`} op={op} />
                ))}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
