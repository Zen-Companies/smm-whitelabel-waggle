import { isIP } from "node:net";

// Which URLs the website reader may open at all (before DNS): http or https, the default ports
// only, no user:password, no IP-address hosts, no local names. Pure.

export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: UrlRefusal };
export type UrlRefusal = "invalid" | "scheme" | "port" | "credentials" | "ip_host" | "local_host";

const LOCAL_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home", ".arpa", ".intranet"];

export function checkUrl(raw: string | URL): UrlCheck {
  let url: URL;
  try {
    url = typeof raw === "string" ? new URL(raw) : new URL(raw.href);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, reason: "scheme" };
  // URL drops the default port, so any port left is a non-default one; 80 on https and 443 on
  // http are allowed too (the board: ports 80 and 443).
  if (url.port && url.port !== "80" && url.port !== "443") return { ok: false, reason: "port" };
  if (url.username || url.password) return { ok: false, reason: "credentials" };
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isIP(host) || /^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return { ok: false, reason: "ip_host" };
  }
  if (!host.includes(".") || host === "localhost" || LOCAL_SUFFIXES.some((s) => host.endsWith(s))) {
    return { ok: false, reason: "local_host" };
  }
  url.hash = "";
  return { ok: true, url };
}

/** What the owner typed ("sunnyside.ph", "linktr.ee/x") as a URL to check, or null. */
export function normaliseTypedUrl(input: string): string | null {
  const s = input.trim();
  if (!s || s.length > 500 || /\s/.test(s)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
  const r = checkUrl(withScheme);
  return r.ok ? r.url.href : null;
}
