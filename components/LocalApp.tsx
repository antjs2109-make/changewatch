"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildSeedState } from "@/lib/seed";
import { runLocalSimulation, type SimulatorOutcome } from "@/lib/simulator";
import { addMonitorToState, applyScanOutcome } from "@/lib/storeReducer";
import type {
  AddMonitorHandlerResult,
  ScanFailureCodeLike,
  ScanOutcome,
  ScanResultSummary,
  WatchState,
} from "@/lib/types";
import { buildViews } from "@/lib/view";
import { ChangeWatchApp } from "./ChangeWatchApp";

const STORAGE_KEY = "changewatch:v1";

interface ScanApiResponse {
  status?: string;
  contentMd?: string;
  fetchedAt?: number;
  reason?: string;
  message?: string;
}

function loadPersistedState(): WatchState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return buildSeedState();
    const parsed = JSON.parse(raw) as WatchState;
    if (
      parsed &&
      Array.isArray(parsed.monitors) &&
      Array.isArray(parsed.snapshots) &&
      Array.isArray(parsed.diffs) &&
      parsed.monitors.length > 0
    ) {
      return parsed;
    }
  } catch {
    // Corrupted or unavailable storage — fall back to the bundled seed.
  }
  return buildSeedState();
}

/**
 * Zero-config demo mode: the same UI backed by bundled pre-crawled snapshots
 * (localStorage). Live scans go through /api/scan, which calls Firecrawl when
 * FIRECRAWL_API_KEY is configured and otherwise returns a graceful fallback.
 */
export function LocalApp({ initialMonitorId }: { initialMonitorId?: string }) {
  // First render (server + client) uses the deterministic seed state so the
  // page hydration matches and the first diff is visible immediately.
  const [state, setState] = useState<WatchState>(() => buildSeedState());
  const [hydrated, setHydrated] = useState(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    setState(loadPersistedState());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage full / blocked (private mode) — demo still works in memory.
    }
  }, [state, hydrated]);

  const handleScan = useCallback(async (monitorId: string): Promise<ScanResultSummary> => {
    const monitor = stateRef.current.monitors.find((m) => m.id === monitorId);
    if (!monitor) return { status: "error", message: "Monitor not found." };

    let outcome: ScanOutcome;
    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: monitor.url, monitorId }),
      });
      const data = (await res.json().catch(() => null)) as ScanApiResponse | null;

      if (res.ok && data?.status === "ok" && typeof data.contentMd === "string") {
        outcome = {
          status: "ok",
          monitorId,
          fetchedAt: typeof data.fetchedAt === "number" ? data.fetchedAt : Date.now(),
          contentMd: data.contentMd,
          provider: "firecrawl",
        };
      } else if (data?.status === "fallback") {
        outcome = {
          status: "fallback",
          monitorId,
          reason: (data.reason as ScanFailureCodeLike) ?? "upstream",
          message:
            data.message ??
            "Live scan is unavailable right now. Showing the pre-crawled snapshot comparison instead.",
        };
      } else {
        outcome = {
          status: "error",
          monitorId,
          message: data?.message ?? `Scan failed (HTTP ${res.status}).`,
        };
      }
    } catch {
      outcome = {
        status: "fallback",
        monitorId,
        reason: "network",
        message:
          "Could not reach the scan endpoint. Showing the pre-crawled snapshot comparison instead.",
      };
    }

    const applied = applyScanOutcome(stateRef.current, monitorId, outcome);
    setState(applied.state);
    return applied.summary;
  }, []);

  const handleAdd = useCallback(
    async (input: { url: string; title?: string }): Promise<AddMonitorHandlerResult> => {
      const result = addMonitorToState(stateRef.current, input, Date.now());
      if (!result.ok || !result.monitor) {
        return { ok: false, error: result.error ?? "Could not add this monitor." };
      }
      setState(result.state);
      return { ok: true, id: result.monitor.id, title: result.monitor.title, url: result.monitor.url };
    },
    [],
  );

  const handleReset = useCallback(() => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    setState(buildSeedState());
  }, []);

  // Keyless live-diff simulator: applies a clearly labeled simulated scan to
  // the local store (same pure reducer as a live scan) → React state update →
  // the feed, diff inspector, and SSRF badges re-render immediately.
  const handleSimulate = useCallback(async (): Promise<SimulatorOutcome> => {
    const result = runLocalSimulation(stateRef.current, Date.now());
    if (!result) {
      throw new Error("No sample monitor is loaded to simulate. Reload the page and try again.");
    }
    setState(result.state);
    return result.outcome;
  }, []);

  const view = useMemo(() => buildViews(state, "local"), [state]);

  return (
    <ChangeWatchApp
      view={view}
      initialMonitorId={initialMonitorId}
      onScan={handleScan}
      onAddMonitor={handleAdd}
      onSimulate={handleSimulate}
      onResetDemo={handleReset}
    />
  );
}
