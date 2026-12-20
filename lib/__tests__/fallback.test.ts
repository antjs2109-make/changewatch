import { describe, expect, it } from "vitest";
import {
  classifyError,
  classifyHttpFailure,
  invalidUrlFailure,
  noApiKeyFailure,
} from "../fallback";

describe("classifyHttpFailure", () => {
  it("maps 402 or billing text to credits_exhausted", () => {
    expect(classifyHttpFailure(402)).toMatchObject({ code: "credits_exhausted", retryable: false });
    expect(classifyHttpFailure(200, "Insufficient credits")).toMatchObject({ code: "credits_exhausted" });
  });

  it("maps 429 to a retryable rate_limited fallback", () => {
    const failure = classifyHttpFailure(429);
    expect(failure.code).toBe("rate_limited");
    expect(failure.retryable).toBe(true);
    expect(failure.message).toContain("Showing the pre-crawled snapshot comparison instead.");
  });

  it("maps 401/403 to unauthorized", () => {
    expect(classifyHttpFailure(401).code).toBe("unauthorized");
    expect(classifyHttpFailure(403).code).toBe("unauthorized");
  });

  it("maps 408/504 to timeout", () => {
    expect(classifyHttpFailure(408).code).toBe("timeout");
    expect(classifyHttpFailure(504).code).toBe("timeout");
  });

  it("maps 400/404/blocked text to blocked", () => {
    expect(classifyHttpFailure(400).code).toBe("blocked");
    expect(classifyHttpFailure(404).code).toBe("blocked");
    expect(classifyHttpFailure(200, "Request blocked by target site")).toMatchObject({ code: "blocked" });
  });

  it("falls back to upstream for other statuses", () => {
    expect(classifyHttpFailure(500).code).toBe("upstream");
    expect(classifyHttpFailure(503).code).toBe("upstream");
  });
});

describe("classifyError", () => {
  it("maps AbortError to timeout", () => {
    const err = Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
    expect(classifyError(err).code).toBe("timeout");
    expect(classifyError(new Error("request timed out")).code).toBe("timeout");
  });

  it("maps anything else to network", () => {
    expect(classifyError(new TypeError("fetch failed")).code).toBe("network");
    expect(classifyError("boom").code).toBe("network");
  });
});

describe("static failures", () => {
  it("noApiKeyFailure is a clear, non-retryable fallback", () => {
    const failure = noApiKeyFailure();
    expect(failure.code).toBe("no_api_key");
    expect(failure.retryable).toBe(false);
    expect(failure.message).toContain("FIRECRAWL_API_KEY");
    expect(failure.message).toContain("pre-crawled snapshot");
  });

  it("invalidUrlFailure points at public http(s) pages", () => {
    expect(invalidUrlFailure().code).toBe("invalid_url");
  });
});
