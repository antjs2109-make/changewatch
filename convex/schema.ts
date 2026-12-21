import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * ChangeWatch — Convex schema (3 tables, exactly as scoped for Build Break Week 1).
 *
 *   watchedUrls : one row per monitored page (+ last check state)
 *   snapshots   : immutable markdown captures with content hash + change score
 *   diffs       : deterministic line diff between consecutive snapshots
 */
export default defineSchema({
  watchedUrls: defineTable({
    url: v.string(),
    title: v.string(),
    category: v.optional(v.string()),
    status: v.union(
      v.literal("active"),
      v.literal("pending"),
      v.literal("paused"),
      v.literal("error"),
    ),
    lastCheckedAt: v.union(v.number(), v.null()),
    lastHash: v.union(v.string(), v.null()),
    createdAt: v.number(),
    provenance: v.optional(v.string()),
  }).index("by_url", ["url"]),

  snapshots: defineTable({
    monitorId: v.id("watchedUrls"),
    contentMd: v.string(),
    contentHash: v.string(),
    fetchedAt: v.number(),
    changeScore: v.number(),
    label: v.optional(v.string()),
    source: v.optional(
      v.union(v.literal("seed"), v.literal("firecrawl"), v.literal("fallback"), v.literal("simulator")),
    ),
  }).index("by_monitor", ["monitorId", "fetchedAt"]),

  diffs: defineTable({
    monitorId: v.id("watchedUrls"),
    fromSnapshotId: v.id("snapshots"),
    toSnapshotId: v.id("snapshots"),
    addedLines: v.array(v.string()),
    removedLines: v.array(v.string()),
    summary: v.string(),
    createdAt: v.number(),
  }).index("by_monitor", ["monitorId", "createdAt"]),
});
