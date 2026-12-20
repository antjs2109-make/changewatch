/**
 * Graceful-fallback policy for live Firecrawl scans.
 * Every failure path maps to a clear, user-facing message — the demo never
 * throws a raw stack trace or an error screen at the visitor.
 */

export type ScanFailureCode =
  | "no_api_key"
  | "invalid_url"
  | "unauthorized"
  | "credits_exhausted"
  | "rate_limited"
  | "blocked"
  | "timeout"
  | "network"
  | "upstream";

export interface ScanFailure {
  code: ScanFailureCode;
  message: string;
  retryable: boolean;
}

const FALLBACK_TAIL = "Showing the pre-crawled snapshot comparison instead.";

export function classifyHttpFailure(status: number, bodyText = ""): ScanFailure {
  const body = bodyText.toLowerCase();
  if (status === 402 || /credit|quota|insufficient|billing|payment/.test(body)) {
    return {
      code: "credits_exhausted",
      message: `Firecrawl credits are unavailable right now (HTTP ${status}). ${FALLBACK_TAIL}`,
      retryable: false,
    };
  }
  if (status === 429 || /rate.?limit|too many requests/.test(body)) {
    return {
      code: "rate_limited",
      message: `Firecrawl rate limit reached (HTTP 429) — try again in a minute. ${FALLBACK_TAIL}`,
      retryable: true,
    };
  }
  if (status === 401 || status === 403) {
    return {
      code: "unauthorized",
      message: `Firecrawl rejected the API key (HTTP ${status}). ${FALLBACK_TAIL}`,
      retryable: false,
    };
  }
  if (status === 408 || status === 504) {
    return {
      code: "timeout",
      message: `The live crawl timed out (HTTP ${status}). ${FALLBACK_TAIL}`,
      retryable: true,
    };
  }
  if (status === 400 || status === 404 || status === 422 || /blocked|forbidden|captcha|protect/.test(body)) {
    return {
      code: "blocked",
      message: `The target site could not be crawled right now (HTTP ${status}). ${FALLBACK_TAIL}`,
      retryable: true,
    };
  }
  return {
    code: "upstream",
    message: `Firecrawl returned an error (HTTP ${status}). ${FALLBACK_TAIL}`,
    retryable: true,
  };
}

/** Map thrown errors (timeout, DNS, fetch failures) to a graceful fallback. */
export function classifyError(error: unknown): ScanFailure {
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : String(error);
  if (name === "AbortError" || name === "TimeoutError" || /aborted|timeout|timed out/i.test(message)) {
    return {
      code: "timeout",
      message: `The live crawl timed out after waiting for the page. ${FALLBACK_TAIL}`,
      retryable: true,
    };
  }
  return {
    code: "network",
    message: `Could not reach Firecrawl from this deployment. ${FALLBACK_TAIL}`,
    retryable: true,
  };
}

export function noApiKeyFailure(): ScanFailure {
  return {
    code: "no_api_key",
    message:
      "Live scan is not configured on this deployment (FIRECRAWL_API_KEY is missing). " +
      FALLBACK_TAIL,
    retryable: false,
  };
}

export function invalidUrlFailure(): ScanFailure {
  return {
    code: "invalid_url",
    message: "That URL cannot be crawled. Use a public http(s) page.",
    retryable: false,
  };
}
