#!/usr/bin/env node
/**
 * Tiny local stand-in for Firecrawl v2 scrape — used to exercise the LIVE scan
 * path end-to-end without spending Firecrawl credits.
 *
 *   node scripts/mock-firecrawl.mjs                 # ok mode, port 3999
 *   MOCK_MODE=402 node scripts/mock-firecrawl.mjs   # simulate credit exhaustion
 *   MOCK_MODE=429 ... | MOCK_MODE=timeout ... | MOCK_MODE=blocked ...
 *
 * Then run the app with:
 *   FIRECRAWL_API_KEY=mock-key FIRECRAWL_API_URL=http://127.0.0.1:3999/scrape npm run dev
 *
 * In "ok" mode it crawls the requested public URL (or a canned markdown when
 * the page is JS-only) and appends a visible note so a fresh snapshot differs
 * from the pre-crawled seed — which produces a real diff.
 */
import http from "node:http";

const PORT = Number(process.env.MOCK_PORT || 3999);
const MODE = process.env.MOCK_MODE || "ok";
const HOST = "127.0.0.1";

const CANNED = `# Mock Notice — 2027 Grant Program

- Deadline: 2027.01.14
- Agency: Ministry of Example

## Summary

This markdown was returned by scripts/mock-firecrawl.mjs in ok mode.
`;

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

async function fetchMarkdownFor(url) {
  try {
    if (url.includes("buildbreak.sh")) {
      const res = await fetch("https://buildbreak.sh/index.md", { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const md = await res.text();
        return md.replace(
          "## Schedule",
          "> **Update (mock live crawl): Week 1 deadline extended to Monday 9:00 AM PT.**\n\n## Schedule",
        );
      }
    }
    const res = await fetch(url, {
      headers: { "User-Agent": "ChangeWatchMockFirecrawl/1.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const html = await res.text();
      const text = html
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (text.length > 80) return `# ${new URL(url).hostname}\n\n${text.slice(0, 4000)}\n`;
    }
  } catch {
    // fall through to canned content
  }
  return CANNED;
}

const server = http.createServer(async (req, res) => {
  if (req.method !== "POST" || !req.url?.startsWith("/scrape")) {
    sendJson(res, 404, { success: false, error: "Use POST /scrape" });
    return;
  }

  let raw = "";
  for await (const chunk of req) raw += chunk;
  let body = {};
  try {
    body = JSON.parse(raw || "{}");
  } catch {
    sendJson(res, 400, { success: false, error: "Invalid JSON" });
    return;
  }
  const url = typeof body.url === "string" ? body.url : "";

  if (MODE === "402") {
    sendJson(res, 402, { success: false, error: "Insufficient credits" });
    return;
  }
  if (MODE === "429") {
    sendJson(res, 429, { success: false, error: "Rate limit exceeded" });
    return;
  }
  if (MODE === "blocked") {
    sendJson(res, 400, { success: false, error: "Request blocked by target site" });
    return;
  }
  if (MODE === "timeout") {
    // Never answer — the app aborts and reports a timeout fallback.
    return;
  }

  const markdown = await fetchMarkdownFor(url);
  sendJson(res, 200, {
    success: true,
    data: {
      markdown,
      metadata: { title: "Mock Firecrawl scrape", sourceURL: url },
    },
  });
});

server.listen(PORT, HOST, () => {
  console.log(`[mock-firecrawl] listening on http://${HOST}:${PORT}/scrape (mode=${MODE})`);
});
