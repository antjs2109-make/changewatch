import { describe, expect, it } from "vitest";
import { displayHost, isPrivateHost, validateMonitorUrl } from "../url";

describe("validateMonitorUrl", () => {
  it("accepts a normal https URL", () => {
    const result = validateMonitorUrl("https://www.bizinfo.go.kr/web/view.do?pblancId=PBLN_1");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.url).toBe("https://www.bizinfo.go.kr/web/view.do?pblancId=PBLN_1");
  });

  it("adds https:// when the scheme is missing", () => {
    const result = validateMonitorUrl("buildbreak.sh");
    expect(result).toEqual({ ok: true, url: "https://buildbreak.sh/" });
  });

  it("drops the fragment", () => {
    const result = validateMonitorUrl("https://example.com/page#section");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.url).toBe("https://example.com/page");
  });

  it("rejects empty input", () => {
    expect(validateMonitorUrl("")).toMatchObject({ ok: false, code: "empty" });
    expect(validateMonitorUrl("   ")).toMatchObject({ ok: false, code: "empty" });
    expect(validateMonitorUrl(undefined)).toMatchObject({ ok: false, code: "empty" });
  });

  it("rejects non-http protocols", () => {
    expect(validateMonitorUrl("javascript:alert(1)")).toMatchObject({ ok: false, code: "protocol" });
    expect(validateMonitorUrl("file:///etc/passwd")).toMatchObject({ ok: false, code: "protocol" });
    expect(validateMonitorUrl("ftp://example.com/a")).toMatchObject({ ok: false, code: "protocol" });
    expect(validateMonitorUrl("data:text/html,hi")).toMatchObject({ ok: false });
  });

  it("rejects embedded credentials", () => {
    expect(validateMonitorUrl("https://user:pass@example.com/")).toMatchObject({
      ok: false,
      code: "credentials",
    });
  });

  it("rejects localhost and private networks", () => {
    const blocked = [
      "http://localhost:3000",
      "http://127.0.0.1/admin",
      "http://10.0.0.5",
      "http://192.168.0.1",
      "http://172.16.0.1",
      "http://172.31.255.255",
      "http://169.254.169.254/latest/meta-data/",
      "http://0.0.0.0",
      "http://[::1]/",
      "http://printer.local",
      "http://service.internal",
      "http://100.64.0.1",
    ];
    for (const url of blocked) {
      expect(validateMonitorUrl(url), url).toMatchObject({ ok: false, code: "private_host" });
    }
  });

  it("allows public IPs and hosts that merely look private", () => {
    expect(validateMonitorUrl("http://8.8.8.8/").ok).toBe(true);
    expect(validateMonitorUrl("https://172.32.0.1/").ok).toBe(true);
    expect(validateMonitorUrl("https://localhost.example.com/").ok).toBe(true);
  });

  it("rejects overlong URLs", () => {
    const long = `https://example.com/${"a".repeat(2100)}`;
    expect(validateMonitorUrl(long)).toMatchObject({ ok: false, code: "too_long" });
  });

  it("rejects malformed URLs", () => {
    expect(validateMonitorUrl("https://").ok).toBe(false);
    expect(validateMonitorUrl("not a url at all").ok).toBe(false);
  });
});

describe("isPrivateHost", () => {
  it("classifies hosts", () => {
    expect(isPrivateHost("localhost")).toBe(true);
    expect(isPrivateHost("example.com")).toBe(false);
    expect(isPrivateHost("198.18.0.1")).toBe(true);
    expect(isPrivateHost("fd00::1")).toBe(true);
  });
});

describe("displayHost", () => {
  it("strips www", () => {
    expect(displayHost("https://www.bizinfo.go.kr/x")).toBe("bizinfo.go.kr");
    expect(displayHost("https://buildbreak.sh/")).toBe("buildbreak.sh");
  });
});
