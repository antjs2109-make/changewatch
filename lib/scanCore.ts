import {
  classifyError,
  classifyHttpFailure,
  invalidUrlFailure,
  noApiKeyFailure,
  type ScanFailureCode,
} from "./fallback";
import { validateMonitorUrl } from "./url";

/** Firecrawl v2 scrape endpoint. Override with FIRECRAWL_API_URL if needed. */
export const DEFAULT_FIRECRAWL_ENDPOINT = "https://api.firecrawl.dev/v2/scrape";

/** Hard cap on stored markdown so one huge page can't bloat the database. */
export const MAX_CONTENT_CHARS = 200_000;

export interface FirecrawlSuccess {
  ok: true;
  contentMd: string;
  title: string | null;
  sourceUrl: string | null;
  fetchedAt: number;
}

export interface FirecrawlFallback {
  ok: false;
  fallback: true;
  reason: ScanFailureCode;
  message: string;
}

export type FirecrawlScanResult = FirecrawlSuccess | FirecrawlFallback;

export interface FirecrawlScanOptions {
  url: string;
  apiKey?: string | null;
  endpoint?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}

/** Parse both v2 ({ success, data: { markdown, metadata } }) and flat payloads. */
export function parseFirecrawlPayload(
  json: unknown,
): { markdown: string; title: string | null; sourceUrl: string | null; success: boolean; error: string } | null {
  if (!json || typeof json !== "object") return null;
  const root = json as Record<string, unknown>;
  const success = root.success !== false;
  const error = typeof root.error === "string" ? root.error : "";
  const data = (root.data && typeof root.data === "object" ? root.data : root) as Record<string, unknown>;
  const markdown =
    typeof data.markdown === "string"
      ? data.markdown
      : typeof data.content === "string"
        ? data.content
        : null;
  const meta = (data.metadata && typeof data.metadata === "object" ? data.metadata : {}) as Record<
    string,
    unknown
  >;
  const title = typeof meta.title === "string" ? meta.title : null;
  const sourceUrl =
    typeof meta.sourceURL === "string"
      ? meta.sourceURL
      : typeof meta.url === "string"
        ? meta.url
        : null;
  if (markdown === null) return { markdown: "", title, sourceUrl, success, error };
  return { markdown, title, sourceUrl, success, error };
}

function fallback(reason: ScanFailureCode, message: string): FirecrawlFallback {
  return { ok: false, fallback: true, reason, message };
}

/**
 * Crawl one URL with Firecrawl and return markdown.
 * NEVER throws: missing key, rate limits, credits, timeouts, and blocked
 * targets all come back as a typed fallback result the UI can render.
 */
export async function performFirecrawlScan(options: FirecrawlScanOptions): Promise<FirecrawlScanResult> {
  const now = options.now ?? Date.now;
  const validation = validateMonitorUrl(options.url);
  if (!validation.ok) {
    const failure = invalidUrlFailure();
    return fallback(failure.code, failure.message);
  }

  const apiKey = (options.apiKey ?? "").trim();
  if (!apiKey) {
    const failure = noApiKeyFailure();
    return fallback(failure.code, failure.message);
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const endpoint = options.endpoint?.trim() || DEFAULT_FIRECRAWL_ENDPOINT;
  const timeoutMs = options.timeoutMs ?? 25_000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        url: validation.url,
        formats: ["markdown"],
        onlyMainContent: true,
      }),
      signal: controller.signal,
    });

    const bodyText = await response.text().catch(() => "");

    if (!response.ok) {
      const failure = classifyHttpFailure(response.status, bodyText);
      return fallback(failure.code, failure.message);
    }

    let json: unknown;
    try {
      json = JSON.parse(bodyText);
    } catch {
      return fallback("upstream", "Firecrawl returned a response that was not valid JSON. Showing the pre-crawled snapshot comparison instead.");
    }

    const parsed = parseFirecrawlPayload(json);
    if (!parsed || parsed.success === false || !parsed.markdown.trim()) {
      const detail = parsed?.error || "empty markdown payload";
      const failure = classifyHttpFailure(200, detail);
      return fallback(failure.code === "credits_exhausted" || failure.code === "rate_limited" ? failure.code : "upstream", failure.message);
    }

    const contentMd =
      parsed.markdown.length > MAX_CONTENT_CHARS
        ? `${parsed.markdown.slice(0, MAX_CONTENT_CHARS)}\n\n<!-- truncated by ChangeWatch at ${MAX_CONTENT_CHARS} characters -->`
        : parsed.markdown;

    return {
      ok: true,
      contentMd,
      title: parsed.title,
      sourceUrl: parsed.sourceUrl,
      fetchedAt: now(),
    };
  } catch (error) {
    const failure = classifyError(error);
    return fallback(failure.code, failure.message);
  } finally {
    clearTimeout(timer);
  }
}
