"use node";

import { v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { performFirecrawlScan } from "../lib/scanCore";

interface ScanOkResult {
  status: "ok";
  fetchedAt: number;
  unchanged: boolean;
  addedCount: number;
  removedCount: number;
  changeScore: number;
  summary: string;
  message: string;
}

interface ScanFallbackResult {
  status: "fallback";
  reason: string;
  message: string;
}

interface ScanErrorResult {
  status: "error";
  message: string;
}

type ScanActionResult = ScanOkResult | ScanFallbackResult | ScanErrorResult;

interface MonitorForScan {
  id: string;
  url: string;
  title: string;
}

interface SavedScan {
  unchanged: boolean;
  addedCount: number;
  removedCount: number;
  changeScore: number;
  summary: string;
  message: string;
}

/**
 * scanUrl — the single Convex Action behind the "Scan now" button.
 *
 * 1. Reads the monitor's URL from Convex.
 * 2. Calls Firecrawl v2 scrape (markdown) using FIRECRAWL_API_KEY.
 * 3. Saves a new snapshot + deterministic diff through an internal mutation,
 *    which updates the reactive `listFull` query — the UI refreshes by itself.
 * 4. On ANY failure (no key, 402 credits, 429 rate limit, timeout, blocked
 *    site) returns { status: "fallback", reason, message } without throwing,
 *    so the visitor keeps seeing the pre-crawled snapshot comparison.
 */
export const scanUrl = action({
  args: { monitorId: v.id("watchedUrls") },
  handler: async (ctx, args): Promise<ScanActionResult> => {
    const monitor = (await ctx.runQuery(internal.monitors.getMonitorForScan, {
      monitorId: args.monitorId,
    })) as MonitorForScan | null;

    if (!monitor) {
      return { status: "error", message: "Monitor not found." };
    }

    const result = await performFirecrawlScan({
      url: monitor.url,
      apiKey: process.env.FIRECRAWL_API_KEY,
      endpoint: process.env.FIRECRAWL_API_URL || undefined,
    });

    if (!result.ok) {
      return {
        status: "fallback",
        reason: result.reason,
        message: result.message,
      };
    }

    const saved = (await ctx.runMutation(internal.monitors.saveScan, {
      monitorId: args.monitorId,
      contentMd: result.contentMd,
      fetchedAt: result.fetchedAt,
    })) as SavedScan;

    return {
      status: "ok",
      fetchedAt: result.fetchedAt,
      unchanged: saved.unchanged,
      addedCount: saved.addedCount,
      removedCount: saved.removedCount,
      changeScore: saved.changeScore,
      summary: saved.summary,
      message: saved.message,
    };
  },
});
