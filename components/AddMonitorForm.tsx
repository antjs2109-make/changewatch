"use client";

import { useState } from "react";
import type { AddMonitorHandler } from "@/lib/types";

interface AddMonitorFormProps {
  onAdd: AddMonitorHandler;
  onAdded?: (result: { id?: string; title?: string; url?: string }) => void;
}

const SAMPLES: { label: string; url: string; title: string }[] = [
  {
    label: "bizinfo 공고 목록",
    url: "https://www.bizinfo.go.kr/web/lay1/bbs/S1T122C128/AS/74/list.do",
    title: "기업마당 — 지원사업 공고 목록",
  },
  {
    label: "Convex pricing",
    url: "https://www.convex.dev/pricing",
    title: "Convex — Pricing",
  },
];

export function AddMonitorForm({ onAdd, onAdded }: AddMonitorFormProps) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const result = await onAdd({ url, title: title.trim() || undefined });
      if (!result.ok) {
        setError(result.error ?? "Could not add this monitor.");
      } else {
        setSuccess(`Added “${result.title ?? result.url ?? url}”. Run the first scan to capture a baseline.`);
        setUrl("");
        setTitle("");
        onAdded?.(result);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add this monitor.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">Add monitor</h3>
          <p className="mt-0.5 text-[12px] text-slate-400">
            Paste any public grant, policy, pricing, or competitor page.
          </p>
        </div>
        <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-slate-400">
          https only
        </span>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <div>
          <label htmlFor="cw-url" className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Page URL
          </label>
          <input
            id="cw-url"
            name="url"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              if (error) setError(null);
            }}
            placeholder="https://www.bizinfo.go.kr/… or buildbreak.sh"
            className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2.5 font-mono text-[12.5px] text-slate-100 placeholder:text-slate-600 outline-none transition focus:border-emerald-400/60 focus:ring-2 focus:ring-emerald-400/20"
          />
        </div>

        <div>
          <label htmlFor="cw-title" className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Label <span className="normal-case text-slate-500">(optional)</span>
          </label>
          <input
            id="cw-title"
            name="title"
            type="text"
            autoComplete="off"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. 2027 R&D grant notice"
            className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2.5 text-[12.5px] text-slate-100 placeholder:text-slate-600 outline-none transition focus:border-emerald-400/60 focus:ring-2 focus:ring-emerald-400/20"
          />
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-[12px] text-rose-200">
            {error}
          </p>
        )}
        {success && (
          <p role="status" className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-[12px] text-emerald-200">
            {success}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={submitting || url.trim() === ""}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-100 px-4 py-2 text-[13px] font-bold text-slate-950 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <>
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-900/25 border-t-slate-900" />
                Adding…
              </>
            ) : (
              <>
                <span className="text-base leading-none">+</span> Add monitor
              </>
            )}
          </button>
          <span className="text-[11px] text-slate-500">Public http(s) pages only. Localhost / private IPs are blocked.</span>
        </div>
      </form>

      <div className="mt-4 border-t border-white/10 pt-3">
        <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
          One-click sample URLs
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {SAMPLES.map((s) => (
            <button
              key={s.url}
              type="button"
              onClick={() => {
                setUrl(s.url);
                setTitle(s.title);
                setError(null);
                setSuccess(null);
              }}
              className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11.5px] text-slate-300 transition hover:border-emerald-400/40 hover:text-emerald-200"
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
