import { NextResponse } from "next/server";
import { performFirecrawlScan } from "@/lib/scanCore";
import { validateMonitorUrl } from "@/lib/url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ScanRequestBody {
  url?: unknown;
  monitorId?: unknown;
}

/**
 * POST /api/scan
 * Body: { url: string, monitorId?: string }
 *
 * Live Firecrawl scan for the zero-config (browser storage) demo mode.
 * When NEXT_PUBLIC_CONVEX_URL is configured, the client calls the Convex
 * `scanUrl` action instead — both use the same performFirecrawlScan() logic.
 *
 * Always answers with JSON and never 500s on upstream problems:
 *   200 { status: "ok", contentMd, fetchedAt, ... }
 *   200 { status: "fallback", reason, message }   ← UI shows pre-crawled snapshots
 *   400 { status: "error", message, code }        ← invalid input only
 */
export async function POST(request: Request) {
  let body: ScanRequestBody;
  try {
    body = (await request.json()) as ScanRequestBody;
  } catch {
    return NextResponse.json({ status: "error", message: "Invalid JSON body." }, { status: 400 });
  }

  const monitorId = typeof body.monitorId === "string" ? body.monitorId : "";
  const validation = validateMonitorUrl(body.url);
  if (!validation.ok) {
    return NextResponse.json(
      { status: "error", monitorId, message: validation.error, code: validation.code },
      { status: 400 },
    );
  }

  const result = await performFirecrawlScan({
    url: validation.url,
    apiKey: process.env.FIRECRAWL_API_KEY,
    endpoint: process.env.FIRECRAWL_API_URL || undefined,
  });

  if (result.ok) {
    return NextResponse.json(
      {
        status: "ok",
        monitorId,
        fetchedAt: result.fetchedAt,
        contentMd: result.contentMd,
        title: result.title,
        sourceUrl: result.sourceUrl,
        provider: "firecrawl",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    { status: "fallback", monitorId, reason: result.reason, message: result.message },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export function GET() {
  return NextResponse.json(
    { status: "error", message: "Use POST /api/scan with { url }." },
    { status: 405 },
  );
}
