import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_FIRECRAWL_ENDPOINT,
  MAX_CONTENT_CHARS,
  parseFirecrawlPayload,
  performFirecrawlScan,
} from "../scanCore";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("performFirecrawlScan", () => {
  it("returns a no_api_key fallback without calling the network", async () => {
    const fetchImpl = vi.fn();
    const result = await performFirecrawlScan({
      url: "https://example.com/policy",
      apiKey: "",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, fallback: true, reason: "no_api_key" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects private or invalid URLs before calling the network", async () => {
    const fetchImpl = vi.fn();
    const result = await performFirecrawlScan({
      url: "http://127.0.0.1/secret",
      apiKey: "fc-test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, fallback: true, reason: "invalid_url" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("calls Firecrawl v2 scrape with markdown format and bearer auth", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        success: true,
        data: { markdown: "# Hello\nDeadline 2025.10.20", metadata: { title: "Notice", sourceURL: "https://example.com/policy" } },
      }),
    );
    const result = await performFirecrawlScan({
      url: "https://example.com/policy",
      apiKey: "fc-test-key",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => 1_700_000_000_000,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [endpoint, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(endpoint).toBe(DEFAULT_FIRECRAWL_ENDPOINT);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer fc-test-key");
    expect(JSON.parse(String(init.body))).toEqual({
      url: "https://example.com/policy",
      formats: ["markdown"],
      onlyMainContent: true,
    });
    expect(result).toEqual({
      ok: true,
      contentMd: "# Hello\nDeadline 2025.10.20",
      title: "Notice",
      sourceUrl: "https://example.com/policy",
      fetchedAt: 1_700_000_000_000,
    });
  });

  it("returns credits_exhausted fallback on HTTP 402", async () => {
    const fetchImpl = vi.fn(async () => new Response("insufficient credits", { status: 402 }));
    const result = await performFirecrawlScan({
      url: "https://example.com/",
      apiKey: "fc-test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, fallback: true, reason: "credits_exhausted" });
  });

  it("returns rate_limited fallback on HTTP 429", async () => {
    const fetchImpl = vi.fn(async () => new Response("slow down", { status: 429 }));
    const result = await performFirecrawlScan({
      url: "https://example.com/",
      apiKey: "fc-test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, fallback: true, reason: "rate_limited" });
  });

  it("returns upstream fallback when the payload has success:false", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ success: false, error: "Crawl failed" }));
    const result = await performFirecrawlScan({
      url: "https://example.com/",
      apiKey: "fc-test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, fallback: true, reason: "upstream" });
  });

  it("returns upstream fallback for empty markdown", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ success: true, data: { markdown: "   " } }));
    const result = await performFirecrawlScan({
      url: "https://example.com/",
      apiKey: "fc-test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, fallback: true, reason: "upstream" });
  });

  it("never throws when fetch rejects", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const result = await performFirecrawlScan({
      url: "https://example.com/",
      apiKey: "fc-test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, fallback: true, reason: "network" });
  });

  it("aborts a hung request and returns timeout fallback", async () => {
    const fetchImpl = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(Object.assign(new Error("The operation was aborted"), { name: "AbortError" }));
          });
        }),
    );
    const result = await performFirecrawlScan({
      url: "https://example.com/",
      apiKey: "fc-test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      timeoutMs: 15,
    });
    expect(result).toMatchObject({ ok: false, fallback: true, reason: "timeout" });
  });

  it("truncates huge markdown to MAX_CONTENT_CHARS", async () => {
    const huge = "x".repeat(MAX_CONTENT_CHARS + 5000);
    const fetchImpl = vi.fn(async () => jsonResponse({ success: true, data: { markdown: huge } }));
    const result = await performFirecrawlScan({
      url: "https://example.com/",
      apiKey: "fc-test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.contentMd.length).toBeLessThan(MAX_CONTENT_CHARS + 200);
      expect(result.contentMd).toContain("truncated by ChangeWatch");
    }
  });

  it("uses a custom endpoint when provided", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ success: true, data: { markdown: "ok" } }));
    await performFirecrawlScan({
      url: "https://example.com/",
      apiKey: "fc-test",
      endpoint: "https://firecrawl.internal/scrape",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect((fetchImpl.mock.calls[0] as unknown as [string])[0]).toBe("https://firecrawl.internal/scrape");
  });
});

describe("parseFirecrawlPayload", () => {
  it("parses v2 payloads", () => {
    const parsed = parseFirecrawlPayload({
      success: true,
      data: { markdown: "# hi", metadata: { title: "T", sourceURL: "https://x.test" } },
    });
    expect(parsed).toMatchObject({ markdown: "# hi", title: "T", sourceUrl: "https://x.test", success: true });
  });

  it("returns null for non-objects", () => {
    expect(parseFirecrawlPayload("nope")).toBeNull();
    expect(parseFirecrawlPayload(null)).toBeNull();
  });
});
