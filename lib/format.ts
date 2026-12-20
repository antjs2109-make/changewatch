import type { Severity } from "./diff";

/** UTC, deterministic on server and client (no hydration mismatch). */
export function formatUtc(ts: number, opts: { seconds?: boolean } = {}): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  const base = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(
    d.getUTCHours(),
  )}:${pad(d.getUTCMinutes())}`;
  return opts.seconds ? `${base}:${pad(d.getUTCSeconds())} UTC` : `${base} UTC`;
}

export function shortHash(hash: string | null | undefined): string {
  if (!hash) return "—";
  return hash.slice(0, 10);
}

export function severityLabel(severity: Severity): string {
  switch (severity) {
    case "high":
      return "HIGH";
    case "medium":
      return "MEDIUM";
    case "low":
      return "LOW";
    default:
      return "NONE";
  }
}

export interface SeverityStyle {
  badge: string;
  dot: string;
  label: string;
  bar: string;
}

export const SEVERITY_STYLES: Record<Severity, SeverityStyle> = {
  high: {
    badge: "bg-rose-500/15 text-rose-300 ring-1 ring-inset ring-rose-500/40",
    dot: "bg-rose-400",
    label: "text-rose-300",
    bar: "bg-rose-400",
  },
  medium: {
    badge: "bg-amber-500/15 text-amber-300 ring-1 ring-inset ring-amber-500/40",
    dot: "bg-amber-400",
    label: "text-amber-300",
    bar: "bg-amber-400",
  },
  low: {
    badge: "bg-sky-500/15 text-sky-300 ring-1 ring-inset ring-sky-500/40",
    dot: "bg-sky-400",
    label: "text-sky-300",
    bar: "bg-sky-400",
  },
  none: {
    badge: "bg-slate-500/15 text-slate-300 ring-1 ring-inset ring-slate-500/40",
    dot: "bg-slate-400",
    label: "text-slate-300",
    bar: "bg-slate-400",
  },
};

export function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}
