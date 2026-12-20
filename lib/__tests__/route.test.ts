import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/scan/route";

function postRequest(body: unknown): Request {
  return new Request("http://localhost/api/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/scan", () => {
  const originalKey = process.env.FIRECRAWL_API_KEY;
  const originalUrl = process.env.FIRECRAWL_API_URL;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.FIRECRAWL_API_KEY;
    else process.env.FIRECRAWL_API_KEY = originalKey;
    if (originalUrl === undefined) delete process.env.FIRECRAWL_API_URL;
    else process.env.FIRECRAWL_API_URL = originalUrl;
    vi.unstubAllGlobals();
  });

  it("returns 400 for malformed JSON", async () => {
    const res = await POST(postRequest("not-json"));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ status: "error" });
  });

  it("returns 400 for private or non-http URLs", async () => {
    const res = await POST(postRequest({ url: "http://127.0.0.1:3000/admin", monitorId: "x" }));
    expect(res.status).toBe(400);
    const json = (await res.json()) as { status: string; code: string; monitorId: string };
    expect(json).toMatchObject({ status: "error", code: "private_host", monitorId: "x" });
  });

  it("returns a 200 fallback (never 500) when FIRECRAWL_API_KEY is missing", async () => {
    delete process.env.FIRECRAWL_API_KEY;
    const res = await POST(postRequest({ url: "https://buildbreak.sh/", monitorId: "seed-buildbreak" }));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { status: string; reason: string; monitorId: string; message: string };
    expect(json.status).toBe("fallback");
    expect(json.reason).toBe("no_api_key");
    expect(json.monitorId).toBe("seed-buildbreak");
    expect(json.message).toContain("pre-crawled snapshot");
  });

  it("returns 200 ok with markdown when Firecrawl succeeds", async () => {
    process.env.FIRECRAWL_API_KEY = "fc-test-key";
    process.env.FIRECRAWL_API_URL = "https://firecrawl.mock.test/scrape";
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            markdown: "# Notice\nDeadline: 2027.01.14",
            metadata: { title: "Mock Notice", sourceURL: "https://example.com/notice" },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await POST(postRequest({ url: "https://example.com/notice", monitorId: "m1" }));
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      status: string;
      contentMd: string;
      provider: string;
      fetchedAt: number;
      monitorId: string;
    };
    expect(json).toMatchObject({
      status: "ok",
      monitorId: "m1",
      provider: "firecrawl",
      contentMd: "# Notice\nDeadline: 2027.01.14",
    });
    expect(typeof json.fetchedAt).toBe("number");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toBe("https://firecrawl.mock.test/scrape");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer fc-test-key");
  });

  it("returns 200 fallback on Firecrawl credit exhaustion (402)", async () => {
    process.env.FIRECRAWL_API_KEY = "fc-test-key";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("insufficient credits", { status: 402 })),
    );
    const res = await POST(postRequest({ url: "https://example.com/notice", monitorId: "m1" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "fallback", reason: "credits_exhausted" });
  });
});
