"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConvexProvider, ConvexReactClient, useAction, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { severityFromScore } from "@/lib/diff";
import { buildSeedState, SEED_FILE } from "@/lib/seed";
import { SIMULATOR_SSRF_PROBES, type SimulatorOutcome, type SsrfProbeResult } from "@/lib/simulator";
import type {
  AddMonitorHandlerResult,
  DiffRecord,
  MonitorRecord,
  ScanFailureCodeLike,
  ScanResultSummary,
  SnapshotRecord,
  WatchView,
} from "@/lib/types";
import { buildViews } from "@/lib/view";
import { ChangeWatchApp } from "./ChangeWatchApp";

interface RemoteState {
  monitors: MonitorRecord[];
  snapshots: SnapshotRecord[];
  diffs: DiffRecord[];
}

interface ScanActionOk {
  status: "ok";
  fetchedAt: number;
  unchanged: boolean;
  addedCount: number;
  removedCount: number;
  changeScore: number;
  summary: string;
  message: string;
}

interface ScanActionFallback {
  status: "fallback";
  reason: string;
  message: string;
}

interface ScanActionError {
  status: "error";
  message: string;
}

type ScanActionResponse = ScanActionOk | ScanActionFallback | ScanActionError;

interface SimulateActionResponse {
  status: "ok";
  monitorId: string;
  monitorTitle: string;
  monitorUrl: string;
  at: number;
  addedLines: string[];
  removedLines: string[];
  changeScore: number;
  summary: string;
  message: string;
  probes: SsrfProbeResult[];
}

function cleanConvexError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const firstLine = raw.split("\n")[0] ?? raw;
  return firstLine
    .replace(/\[CONVEX[^\]]*\]\s*/g, "")
    .replace(/^Uncaught Error:\s*/i, "")
    .replace(/^Server Error:\s*/i, "")
    .trim();
}

function ConvexDashboard({ initialMonitorId }: { initialMonitorId?: string }) {
  const remote = useQuery(api.monitors.listFull) as RemoteState | undefined;
  const scanAction = useAction(api.scans.scanUrl);
  const addMutation = useMutation(api.monitors.addMonitor);
  const seedMutation = useMutation(api.monitors.seedDemo);
  const simulateMutation = useMutation(api.monitors.simulateScan);

  const seedState = useMemo(() => buildSeedState(), []);
  const autoSeedTried = useRef(false);
  const seedingRef = useRef(false);
  const [seeding, setSeeding] = useState(false);

  const runSeed = useCallback(async () => {
    if (seedingRef.current) return;
    seedingRef.current = true;
    setSeeding(true);
    try {
      await seedMutation({
        monitors: SEED_FILE.monitors.map((m) => ({
          url: m.url,
          title: m.title,
          category: m.category,
          provenance: m.provenance,
          snapshots: m.snapshots.map((s) => ({
            contentMd: s.contentMd,
            fetchedAt: Date.parse(s.fetchedAt),
            label: s.label,
          })),
        })),
      });
    } catch (err) {
      console.error("ChangeWatch: seeding demo data failed", err);
    } finally {
      seedingRef.current = false;
      setSeeding(false);
    }
  }, [seedMutation]);

  // First visit to an empty deployment: seed the 3 pre-crawled monitors so the
  // feed renders immediately. Idempotent on the server (skips existing URLs).
  useEffect(() => {
    if (remote && remote.monitors.length === 0 && !autoSeedTried.current) {
      autoSeedTried.current = true;
      void runSeed();
    }
  }, [remote, runSeed]);

  const view: WatchView = useMemo(() => {
    if (remote && remote.monitors.length > 0) {
      return buildViews(remote, "convex");
    }
    // While connecting or seeding, show the bundled seed as a live preview —
    // never a blank screen.
    return buildViews(seedState, "seed", true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remote, seedState, seeding]);

  const handleScan = useCallback(
    async (monitorId: string): Promise<ScanResultSummary> => {
      if (!remote || remote.monitors.length === 0) {
        return {
          status: "fallback",
          reason: "network",
          message:
            "Convex is still connecting or seeding demo data — showing the pre-crawled snapshot comparison instead.",
        };
      }
      if (!remote.monitors.some((m) => m.id === monitorId)) {
        return {
          status: "fallback",
          reason: "network",
          message: "This monitor is not in Convex yet — showing the pre-crawled snapshot comparison instead.",
        };
      }
      try {
        const res = (await scanAction({ monitorId: monitorId as Id<"watchedUrls"> })) as ScanActionResponse;
        if (res.status === "ok") {
          const score = res.changeScore ?? 0;
          return {
            status: "ok",
            message: res.message,
            unchanged: res.unchanged,
            addedCount: res.addedCount,
            removedCount: res.removedCount,
            changeScore: score,
            severity: severityFromScore(score),
            summary: res.summary,
          };
        }
        if (res.status === "fallback") {
          return {
            status: "fallback",
            reason: (res.reason as ScanFailureCodeLike) ?? "upstream",
            message: res.message,
          };
        }
        return { status: "error", message: res.message };
      } catch (err) {
        return {
          status: "fallback",
          reason: "network",
          message: `Could not complete the Convex scan action (${cleanConvexError(err)}). Showing the pre-crawled snapshot comparison instead.`,
        };
      }
    },
    [remote, scanAction],
  );

  const handleAdd = useCallback(
    async (input: { url: string; title?: string }): Promise<AddMonitorHandlerResult> => {
      try {
        const res = (await addMutation({
          url: input.url,
          title: input.title?.trim() ? input.title.trim() : undefined,
        })) as { id: string };
        return { ok: true, id: res.id, url: input.url, title: input.title };
      } catch (err) {
        return { ok: false, error: cleanConvexError(err) || "Could not add this monitor." };
      }
    },
    [addMutation],
  );

  // Keyless live-diff simulator in Convex mode: the mutation writes a new
  // snapshot + diff, and the reactive useQuery(api.monitors.listFull)
  // subscription pushes the updated feed/inspector without a reload.
  const handleSimulate = useCallback(async (): Promise<SimulatorOutcome> => {
    if (!remote || remote.monitors.length === 0) {
      throw new Error(
        "Convex is still connecting or seeding demo data — try the live-diff simulator again in a moment.",
      );
    }
    const target =
      remote.monitors.find((m) => remote.snapshots.some((s) => s.monitorId === m.id)) ?? remote.monitors[0];
    const res = (await simulateMutation({
      monitorId: target.id as Id<"watchedUrls">,
      probeUrls: [...SIMULATOR_SSRF_PROBES],
    })) as SimulateActionResponse;
    return {
      monitorId: res.monitorId,
      monitorTitle: res.monitorTitle,
      monitorUrl: res.monitorUrl,
      at: res.at,
      addedLines: res.addedLines,
      removedLines: res.removedLines,
      changeScore: res.changeScore,
      severity: severityFromScore(res.changeScore),
      summary: res.summary,
      message: res.message,
      probes: res.probes,
    };
  }, [remote, simulateMutation]);

  return (
    <ChangeWatchApp
      view={view}
      initialMonitorId={initialMonitorId}
      onScan={handleScan}
      onAddMonitor={handleAdd}
      onSimulate={handleSimulate}
    />
  );
}

/**
 * Live Convex mode. Rendered when NEXT_PUBLIC_CONVEX_URL is configured.
 * Queries are reactive: after the scanUrl action saves a snapshot + diff, the
 * feed and inspector update without a page reload.
 */
export function ConvexApp({ convexUrl, initialMonitorId }: { convexUrl: string; initialMonitorId?: string }) {
  const client = useMemo(() => new ConvexReactClient(convexUrl), [convexUrl]);
  useEffect(() => {
    return () => {
      void client.close();
    };
  }, [client]);

  return (
    <ConvexProvider client={client}>
      <ConvexDashboard initialMonitorId={initialMonitorId} />
    </ConvexProvider>
  );
}
