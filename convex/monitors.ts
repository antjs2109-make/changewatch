import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import { buildDiff, normalizeContent, severityFromScore, sha256Hex } from "../lib/diff";
import { SIMULATOR_SSRF_PROBES, runSsrfGuardProbes, simulatePageUpdate } from "../lib/simulator";
import { displayHost, validateMonitorUrl } from "../lib/url";

/**
 * Save a new snapshot for a monitor and, when a previous snapshot exists,
 * compute and persist the deterministic diff. Used by both the `scanUrl`
 * action and the `seedDemo` mutation so seed and live scans behave the same.
 */
async function persistSnapshot(
  ctx: MutationCtx,
  args: { monitorId: import("./_generated/dataModel").Id<"watchedUrls">; contentMd: string; fetchedAt: number; label?: string; source: "seed" | "firecrawl" | "fallback" | "simulator" },
) {
  const monitor = await ctx.db.get(args.monitorId);
  if (!monitor) throw new Error("Monitor not found");

  const contentHash = sha256Hex(normalizeContent(args.contentMd));
  const latest = await ctx.db
    .query("snapshots")
    .withIndex("by_monitor", (q) => q.eq("monitorId", args.monitorId))
    .order("desc")
    .first();

  // Unchanged page: just record the check on the monitor, don't duplicate data.
  if (latest && latest.contentHash === contentHash) {
    await ctx.db.patch(args.monitorId, {
      status: "active",
      lastCheckedAt: args.fetchedAt,
      lastHash: contentHash,
    });
    return {
      unchanged: true as const,
      addedCount: 0,
      removedCount: 0,
      addedLines: [] as string[],
      removedLines: [] as string[],
      changeScore: 0,
      summary: "No changes detected.",
      message: "No changes detected — the page hash matches the last snapshot.",
    };
  }

  let changeScore = 0;
  let summaryText = "Baseline snapshot saved.";
  let addedLines: string[] = [];
  let removedLines: string[] = [];
  let addedCount = 0;
  let removedCount = 0;
  const diffLinesOut: string[] = [];

  if (latest) {
    const computed = buildDiff(latest.contentMd, args.contentMd);
    changeScore = computed.changeScore;
    summaryText = computed.summary;
    addedLines = computed.addedLines;
    removedLines = computed.removedLines;
    addedCount = computed.addedCount;
    removedCount = computed.removedCount;
    diffLinesOut.push(...computed.addedLines);
  }

  const snapshotId = await ctx.db.insert("snapshots", {
    monitorId: args.monitorId,
    contentMd: args.contentMd,
    contentHash,
    fetchedAt: args.fetchedAt,
    changeScore,
    label: args.label,
    source: args.source,
  });

  if (latest) {
    await ctx.db.insert("diffs", {
      monitorId: args.monitorId,
      fromSnapshotId: latest._id,
      toSnapshotId: snapshotId,
      addedLines,
      removedLines,
      summary: summaryText,
      createdAt: args.fetchedAt,
    });
  }

  await ctx.db.patch(args.monitorId, {
    status: "active",
    lastCheckedAt: args.fetchedAt,
    lastHash: contentHash,
  });

  const severity = severityFromScore(changeScore);
  return {
    unchanged: false as const,
    addedCount,
    removedCount,
    addedLines,
    removedLines,
    changeScore,
    summary: summaryText,
    message: latest
      ? changeScore > 0
        ? `Change detected · score ${changeScore} (${severity})`
        : "Page re-crawled — content matches the last snapshot."
      : "Baseline snapshot saved. The next scan will diff against it.",
  };
}

/**
 * Full reactive feed: monitors + their snapshots + their diffs in one query.
 * Shaped like the client's WatchState so the UI code is identical in
 * Convex mode and browser demo mode.
 */
export const listFull = query({
  args: {},
  handler: async (ctx) => {
    const monitorDocs = await ctx.db.query("watchedUrls").order("asc").collect();

    const monitors = [];
    const snapshots = [];
    const diffs = [];

    for (const doc of monitorDocs) {
      const snapDocs = await ctx.db
        .query("snapshots")
        .withIndex("by_monitor", (q) => q.eq("monitorId", doc._id))
        .order("asc")
        .collect();
      const diffDocs = await ctx.db
        .query("diffs")
        .withIndex("by_monitor", (q) => q.eq("monitorId", doc._id))
        .order("asc")
        .collect();

      monitors.push({
        id: doc._id as string,
        url: doc.url,
        title: doc.title,
        category: doc.category,
        status: doc.status,
        lastCheckedAt: doc.lastCheckedAt,
        lastHash: doc.lastHash,
        createdAt: doc.createdAt,
        provenance: doc.provenance,
      });
      for (const s of snapDocs) {
        snapshots.push({
          id: s._id as string,
          monitorId: s.monitorId as string,
          contentMd: s.contentMd,
          contentHash: s.contentHash,
          fetchedAt: s.fetchedAt,
          changeScore: s.changeScore,
          label: s.label,
          source: s.source ?? ("seed" as const),
        });
      }
      for (const d of diffDocs) {
        diffs.push({
          id: d._id as string,
          monitorId: d.monitorId as string,
          fromSnapshotId: d.fromSnapshotId as string,
          toSnapshotId: d.toSnapshotId as string,
          addedLines: d.addedLines,
          removedLines: d.removedLines,
          summary: d.summary,
          createdAt: d.createdAt,
        });
      }
    }

    return { monitors, snapshots, diffs };
  },
});

/** Add a monitor from the Add Monitor form. */
export const addMonitor = mutation({
  args: { url: v.string(), title: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const validation = validateMonitorUrl(args.url);
    if (!validation.ok) throw new Error(validation.error);

    const existing = await ctx.db
      .query("watchedUrls")
      .withIndex("by_url", (q) => q.eq("url", validation.url))
      .first();
    if (existing) throw new Error("You are already watching this URL.");

    const now = Date.now();
    const title = (args.title ?? "").trim() || displayHost(validation.url);
    const monitorId = await ctx.db.insert("watchedUrls", {
      url: validation.url,
      title: title.slice(0, 160),
      category: "Custom monitor",
      status: "pending",
      lastCheckedAt: null,
      lastHash: null,
      createdAt: now,
      provenance: "Added from the Add Monitor form. Click Scan now to fetch the first baseline with Firecrawl.",
    });
    return { id: monitorId as string };
  },
});

/** Internal: the scanUrl action reads the monitor to get its URL. */
export const getMonitorForScan = internalQuery({
  args: { monitorId: v.id("watchedUrls") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.monitorId);
    if (!doc) return null;
    return { id: doc._id as string, url: doc.url, title: doc.title };
  },
});

/** Internal: persist the Firecrawl result for a monitor (called by scanUrl). */
export const saveScan = internalMutation({
  args: {
    monitorId: v.id("watchedUrls"),
    contentMd: v.string(),
    fetchedAt: v.number(),
    label: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return await persistSnapshot(ctx, {
      monitorId: args.monitorId,
      contentMd: args.contentMd,
      fetchedAt: args.fetchedAt,
      label: args.label ?? `Live scan · Firecrawl · ${new Date(args.fetchedAt).toISOString()}`,
      source: "firecrawl",
    });
  },
});

/**
 * Keyless "Live Diff + SSRF Block" simulator for Convex mode.
 *
 * Writes one clearly labeled snapshot (`source: "simulator"`) computed by the
 * shared `simulatePageUpdate` + `persistSnapshot` path, so the reactive
 * `listFull` query pushes the new diff to the screen without a reload and
 * without a Firecrawl key. Returns the diff lines, score, and the SSRF guard
 * results for the internal probe URLs.
 */
export const simulateScan = mutation({
  args: {
    monitorId: v.id("watchedUrls"),
    probeUrls: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const monitor = await ctx.db.get(args.monitorId);
    if (!monitor) throw new Error("Monitor not found.");

    const latest = await ctx.db
      .query("snapshots")
      .withIndex("by_monitor", (q) => q.eq("monitorId", args.monitorId))
      .order("desc")
      .first();
    if (!latest) throw new Error("Run the first scan before starting the live-diff simulator.");

    const now = Date.now();
    const nextContent = simulatePageUpdate(latest.contentMd, now);
    const probes = runSsrfGuardProbes(args.probeUrls ?? SIMULATOR_SSRF_PROBES);

    const saved = await persistSnapshot(ctx, {
      monitorId: args.monitorId,
      contentMd: nextContent,
      fetchedAt: now,
      label: `Simulated scan · keyless simulator · ${new Date(now).toISOString()}`,
      source: "simulator",
    });

    return {
      status: "ok" as const,
      monitorId: args.monitorId as string,
      monitorTitle: monitor.title,
      monitorUrl: monitor.url,
      at: now,
      addedLines: saved.addedLines,
      removedLines: saved.removedLines,
      changeScore: saved.changeScore,
      summary: saved.summary,
      message: saved.message,
      probes,
    };
  },
});

/**
 * Seed the 3 pre-crawled demo monitors into an empty Convex deployment.
 * Idempotent: URLs that already exist are skipped.
 * The client sends the bundled snapshot payload (lib/seed/snapshots.json),
 * so the exact same before/after content is used in demo and Convex mode.
 */
export const seedDemo = mutation({
  args: {
    monitors: v.array(
      v.object({
        url: v.string(),
        title: v.string(),
        category: v.optional(v.string()),
        provenance: v.optional(v.string()),
        snapshots: v.array(
          v.object({
            contentMd: v.string(),
            fetchedAt: v.number(),
            label: v.optional(v.string()),
          }),
        ),
      }),
    ),
  },
  handler: async (ctx, args) => {
    let inserted = 0;
    let skipped = 0;

    for (const m of args.monitors) {
      const existing = await ctx.db
        .query("watchedUrls")
        .withIndex("by_url", (q) => q.eq("url", m.url))
        .first();
      if (existing) {
        skipped++;
        continue;
      }

      const ordered = [...m.snapshots].sort((a, b) => a.fetchedAt - b.fetchedAt);
      const createdAt = ordered[0]?.fetchedAt ?? Date.now();
      const monitorId = await ctx.db.insert("watchedUrls", {
        url: m.url,
        title: m.title,
        category: m.category,
        status: "active",
        lastCheckedAt: null,
        lastHash: null,
        createdAt,
        provenance: m.provenance,
      });

      for (const s of ordered) {
        await persistSnapshot(ctx, {
          monitorId,
          contentMd: s.contentMd,
          fetchedAt: s.fetchedAt,
          label: s.label,
          source: "seed",
        });
      }
      inserted++;
    }

    return { inserted, skipped };
  },
});
