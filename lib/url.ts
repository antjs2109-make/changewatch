/**
 * URL validation and normalization for monitored pages.
 * Shared by the Add Monitor form (client) and the scan API route (server),
 * and used by the Convex action. Blocks non-http schemes and obviously
 * internal/private hosts so a public-facing demo cannot be pointed at
 * localhost, RFC1918 ranges, or link-local metadata addresses.
 */

export const MAX_URL_LENGTH = 2048;

export type UrlErrorCode =
  | "empty"
  | "too_long"
  | "format"
  | "protocol"
  | "credentials"
  | "private_host";

export type UrlValidation =
  | { ok: true; url: string }
  | { ok: false; error: string; code: UrlErrorCode };

// Any "scheme:" prefix (javascript:, file:, data:, ftp:, https: …) is treated as a
// scheme so non-http protocols are reported as such. "host:8080" (digits) is not.
const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:(?!\d+(?:[/?#]|$))/;

function parseIPv4(host: string): number[] | null {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((p) => p < 0 || p > 255)) return null;
  return parts;
}

function privateIPv4Rule(parts: number[]): string | null {
  const [a, b] = parts;
  if (a === 0) return "reserved 0.0.0.0/8";
  if (a === 10) return "private RFC1918 10.0.0.0/8";
  if (a === 100 && b >= 64 && b <= 127) return "CGNAT 100.64.0.0/10";
  if (a === 127) return "loopback 127.0.0.0/8";
  if (a === 169 && b === 254) return "link-local / cloud metadata 169.254.0.0/16";
  if (a === 172 && b >= 16 && b <= 31) return "private RFC1918 172.16.0.0/12";
  if (a === 192 && b === 168) return "private RFC1918 192.168.0.0/16";
  if (a === 192 && b === 0) return "IETF protocol 192.0.0.0/24";
  if (a === 198 && (b === 18 || b === 19)) return "benchmarking 198.18.0.0/15";
  if (a >= 224) return "multicast / reserved 224.0.0.0+";
  return null;
}

/**
 * Why a hostname is considered internal/private, or null when it is public.
 * Used by `isPrivateHost` and surfaced by the keyless SSRF simulator badge so
 * the rule that blocked a request is visible, not just a boolean.
 */
export function privateHostRule(hostname: string): string | null {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return "empty host";
  if (host === "localhost" || host.endsWith(".localhost")) return "loopback hostname localhost";
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".home.arpa")) {
    return "internal hostname suffix";
  }
  const v4 = parseIPv4(host);
  if (v4) return privateIPv4Rule(v4);
  if (host.includes(":")) return isPrivateIPv6(host) ? "private IPv6 range (loopback / ULA / link-local)" : null;
  return null;
}

function isPrivateIPv6(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "::" || h === "::1" || h === "0:0:0:0:0:0:0:1" || h === "0:0:0:0:0:0:0:0") return true;
  if (h.startsWith("fc") || h.startsWith("fd")) return true; // unique local fc00::/7
  if (h.startsWith("fe8") || h.startsWith("fe9") || h.startsWith("fea") || h.startsWith("feb")) {
    return true; // link-local fe80::/10
  }
  if (h.startsWith("::ffff:")) {
    const v4 = parseIPv4(h.slice(7));
    if (v4) return privateIPv4Rule(v4) !== null;
  }
  return false;
}

export function isPrivateHost(hostname: string): boolean {
  return privateHostRule(hostname) !== null;
}

/**
 * Validate and normalize a user-supplied URL.
 * - Adds `https://` when no scheme is given.
 * - Allows only http/https.
 * - Rejects embedded credentials and private/internal hosts.
 * - Drops the fragment (it never changes server-rendered content).
 */
export function validateMonitorUrl(input: unknown): UrlValidation {
  if (typeof input !== "string") return { ok: false, code: "empty", error: "Enter a URL to monitor." };
  let raw = input.trim();
  if (!raw) return { ok: false, code: "empty", error: "Enter a URL to monitor." };
  if (raw.length > MAX_URL_LENGTH) {
    return { ok: false, code: "too_long", error: `URL is too long (max ${MAX_URL_LENGTH} characters).` };
  }
  if (!SCHEME_RE.test(raw)) raw = `https://${raw}`;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, code: "format", error: "That does not look like a valid URL." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, code: "protocol", error: "Only http:// and https:// URLs can be monitored." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, code: "credentials", error: "Remove the username/password from the URL." };
  }
  if (!parsed.hostname) {
    return { ok: false, code: "format", error: "That URL has no host name." };
  }
  if (isPrivateHost(parsed.hostname)) {
    return {
      ok: false,
      code: "private_host",
      error: "Internal, localhost, and private-network addresses cannot be monitored.",
    };
  }

  parsed.hash = "";
  return { ok: true, url: parsed.toString() };
}

/** Compact host label for cards, e.g. `bizinfo.go.kr`. */
export function displayHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Trim a long title to a readable card length. */
export function displayTitle(title: string, max = 72): string {
  const clean = title.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}
