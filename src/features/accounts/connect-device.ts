// Richer device details on a connect try (owner's request, 8 Dec). Pure: no I/O, no npm parser.
// The server parses the user agent; the browser adds what only it knows (viewport, pixel ratio,
// language, time zone, cookies on, home-screen app, time on the screen before the tap), sent in a
// short-lived cookie with the tap and checked here with zod. Stored as one jsonb (`client`).

import { z } from "zod";
import { namedApp } from "@/features/auth";

export type OsName = "iOS" | "iPadOS" | "Android" | "Windows" | "macOS" | "ChromeOS" | "Linux";
export type BrowserName =
  | "Safari"
  | "Chrome"
  | "Edge"
  | "Firefox"
  | "Samsung Internet"
  | "Opera"
  | "DuckDuckGo"
  | "Brave"
  | "WebView";
export type DeviceType = "phone" | "tablet" | "desktop";
export type InAppName = "Instagram" | "Facebook" | "Messenger" | "TikTok" | "LinkedIn" | "other";

export interface ParsedAgent {
  os: OsName | null;
  osVersion: string | null;
  browser: BrowserName | null;
  browserVersion: string | null;
  device: DeviceType;
  /** iPhone / iPad / Android phone model when the agent says it, else null. */
  model: string | null;
  inApp: InAppName | null;
}

const ver = (raw: string | undefined, parts = 2): string | null => {
  if (!raw) return null;
  const v = raw.replace(/_/g, ".").split(".").slice(0, parts).join(".");
  return /^\d+(\.\d+)*$/.test(v) ? v : null;
};

const IN_APP: Record<string, InAppName> = {
  Instagram: "Instagram",
  Facebook: "Facebook",
  Messenger: "Messenger",
  TikTok: "TikTok",
  LinkedIn: "LinkedIn",
};

function parseOs(ua: string): { os: OsName | null; osVersion: string | null } {
  let m =
    ua.match(/iPhone OS (\d+[_.]\d+(?:[_.]\d+)?)/) ?? ua.match(/\biPhone\b.*?OS (\d+[_.]\d+)/);
  if (m || /iPhone|iPod/.test(ua)) return { os: "iOS", osVersion: ver(m?.[1]) };
  m = ua.match(/iPad.*?OS (\d+[_.]\d+(?:[_.]\d+)?)/);
  if (m || /iPad/.test(ua)) return { os: "iPadOS", osVersion: ver(m?.[1]) };
  m = ua.match(/Android (\d+(?:\.\d+)?)/);
  if (m || /Android/.test(ua)) return { os: "Android", osVersion: ver(m?.[1]) };
  m = ua.match(/Windows NT (\d+\.\d+)/);
  if (m) {
    // Windows 11 also reports NT 10.0; the agent can't tell them apart.
    const names: Record<string, string> = { "10.0": "10/11", "6.3": "8.1", "6.2": "8", "6.1": "7" };
    return { os: "Windows", osVersion: names[m[1]!] ?? m[1]! };
  }
  if (/Windows/.test(ua)) return { os: "Windows", osVersion: null };
  m = ua.match(/Mac OS X (\d+[_.]\d+(?:[_.]\d+)?)/);
  if (m || /Macintosh/.test(ua)) return { os: "macOS", osVersion: ver(m?.[1]) };
  if (/CrOS/.test(ua)) return { os: "ChromeOS", osVersion: null };
  if (/Linux/.test(ua)) return { os: "Linux", osVersion: null };
  return { os: null, osVersion: null };
}

function parseBrowser(ua: string): { browser: BrowserName | null; browserVersion: string | null } {
  const pick = (browser: BrowserName, re: RegExp) => {
    const m = ua.match(re);
    return m ? { browser, browserVersion: ver(m[1], 1) } : null;
  };
  return (
    pick("Edge", /\b(?:Edg|EdgA|EdgiOS)\/(\d+(?:\.\d+)*)/) ??
    pick("Samsung Internet", /SamsungBrowser\/(\d+(?:\.\d+)*)/) ??
    pick("Opera", /\b(?:OPR|OPiOS|OPT)\/(\d+(?:\.\d+)*)/) ??
    pick("DuckDuckGo", /DuckDuckGo\/(\d+(?:\.\d+)*)/) ??
    pick("Brave", /Brave\/(\d+(?:\.\d+)*)/) ??
    pick("Firefox", /\b(?:Firefox|FxiOS)\/(\d+(?:\.\d+)*)/) ??
    pick("Chrome", /\bCriOS\/(\d+(?:\.\d+)*)/) ??
    // Android's WebView says "; wv)" and carries a Chrome version.
    (/Android[^)]*;\s*wv\)/.test(ua) ? pick("WebView", /Chrome\/(\d+(?:\.\d+)*)/) : null) ??
    pick("Chrome", /\bChrome\/(\d+(?:\.\d+)*)/) ??
    pick("Safari", /Version\/(\d+(?:\.\d+)*).*Safari\//) ??
    // iPhone in-app browsers are WebKit without Safari's token.
    (/AppleWebKit/.test(ua) && /Mobile\//.test(ua)
      ? { browser: "WebView" as const, browserVersion: null }
      : null) ?? { browser: null, browserVersion: null }
  );
}

function parseDevice(ua: string, os: OsName | null): DeviceType {
  if (os === "iPadOS" || /Tablet/i.test(ua)) return "tablet";
  if (os === "iOS") return "phone";
  if (os === "Android") return /Mobile/.test(ua) ? "phone" : "tablet";
  if (/Mobi/i.test(ua)) return "phone";
  return "desktop";
}

function parseModel(ua: string, os: OsName | null): string | null {
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (os !== "Android") return null;
  // "Linux; Android 14; SM-S918B Build/…" or "Android 14; Pixel 8)": the part after the version.
  const m = ua.match(/Android [\d.]+;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?[;)]/);
  const model = m?.[1]?.trim();
  if (!model || /^(K|wv|Linux|U)$/.test(model)) return null;
  return model.slice(0, 40);
}

/** Pure: what the user agent says about the system, browser, device and in-app browser. */
export function parseUserAgent(ua: string | null | undefined): ParsedAgent {
  const s = (ua ?? "").slice(0, 1000);
  const { os, osVersion } = parseOs(s);
  const named = s ? namedApp(s) : null;
  const inApp: InAppName | null = named
    ? (IN_APP[named] ?? "other")
    : /Android[^)]*;\s*wv\)/.test(s)
      ? "other"
      : null;
  const { browser, browserVersion } = parseBrowser(s);
  return {
    os,
    osVersion,
    browser,
    browserVersion,
    device: s ? parseDevice(s, os) : "desktop",
    model: parseModel(s, os),
    inApp,
  };
}

/** What the browser sends with the tap (a cookie, so plain forms carry it too). */
export const clientPayloadSchema = z.object({
  vw: z.number().int().min(0).max(20_000).optional(),
  vh: z.number().int().min(0).max(20_000).optional(),
  dpr: z.number().min(0).max(10).optional(),
  lang: z
    .string()
    .max(35)
    .regex(/^[A-Za-z0-9-]+$/)
    .optional(),
  tz: z
    .string()
    .max(64)
    .regex(/^[A-Za-z0-9_+\-/]+$/)
    .optional(),
  cookies: z.boolean().optional(),
  standalone: z.boolean().optional(),
  /** Time on the screen before the tap, in ms (best effort). */
  ms: z
    .number()
    .int()
    .min(0)
    .max(7 * 24 * 60 * 60 * 1000)
    .optional(),
});
export type ClientPayload = z.infer<typeof clientPayloadSchema>;

/** The cookie the browser sets with the tap; read and cleared by the connect start. */
export const CONNECT_CLIENT_COOKIE = "waggle_connect_client";
/** Bigger than this is ignored (it's a few numbers and two short strings). */
export const CONNECT_CLIENT_MAX = 600;

/** Pure: the cookie's payload, or null when missing, too big or not what the browser sends. */
export function parseClientPayload(raw: string | null | undefined): ClientPayload | null {
  if (!raw || raw.length > CONNECT_CLIENT_MAX) return null;
  let json: unknown;
  try {
    json = JSON.parse(decodeURIComponent(raw));
  } catch {
    return null;
  }
  const parsed = clientPayloadSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/** connect_attempts.client: the parsed agent plus the browser's payload (well under 2 KB). */
export interface ClientDetails {
  os: string | null;
  os_version: string | null;
  browser: string | null;
  browser_version: string | null;
  device: DeviceType;
  model: string | null;
  in_app: InAppName | null;
  viewport: { w: number; h: number } | null;
  dpr: number | null;
  language: string | null;
  timezone: string | null;
  cookies: boolean | null;
  standalone: boolean | null;
}

/** Pure: what's stored on the try. */
export function clientDetails(
  ua: string | null | undefined,
  payload: ClientPayload | null,
): ClientDetails {
  const p = parseUserAgent(ua);
  return {
    os: p.os,
    os_version: p.osVersion,
    browser: p.browser,
    browser_version: p.browserVersion,
    device: p.device,
    model: p.model,
    in_app: p.inApp,
    viewport:
      payload?.vw !== undefined && payload.vh !== undefined
        ? { w: payload.vw, h: payload.vh }
        : null,
    dpr: payload?.dpr !== undefined ? Math.round(payload.dpr * 100) / 100 : null,
    language: payload?.lang ?? null,
    timezone: payload?.tz ?? null,
    cookies: payload?.cookies ?? null,
    standalone: payload?.standalone ?? null,
  };
}

const storedClientSchema = z
  .object({
    os: z.string().nullish(),
    os_version: z.string().nullish(),
    browser: z.string().nullish(),
    browser_version: z.string().nullish(),
    device: z.string().nullish(),
    model: z.string().nullish(),
    in_app: z.string().nullish(),
    viewport: z.object({ w: z.number(), h: z.number() }).nullish(),
    dpr: z.number().nullish(),
    language: z.string().nullish(),
    timezone: z.string().nullish(),
    cookies: z.boolean().nullish(),
    standalone: z.boolean().nullish(),
  })
  .partial();
export type StoredClient = z.infer<typeof storedClientSchema>;

/** Pure: a stored `client` read back (anything off is dropped), or null. */
export function readStoredClient(raw: unknown): StoredClient | null {
  const parsed = storedClientSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Pure: the staff line, e.g. "iPhone · iOS 18.1 · Instagram in-app browser · 390×844". Falls back
 * to parsing the stored user agent for older tries with no `client`.
 */
export function deviceLine(client: StoredClient | null, userAgent: string | null): string | null {
  const c: StoredClient =
    client ??
    (userAgent
      ? (() => {
          const p = parseUserAgent(userAgent);
          return {
            os: p.os,
            os_version: p.osVersion,
            browser: p.browser,
            browser_version: p.browserVersion,
            device: p.device,
            model: p.model,
            in_app: p.inApp,
          };
        })()
      : {});
  const parts: string[] = [];
  const device =
    c.model ??
    (c.device === "phone"
      ? "Phone"
      : c.device === "tablet"
        ? "Tablet"
        : c.device === "desktop"
          ? "Computer"
          : null);
  if (device) parts.push(device);
  if (c.os) parts.push(c.os_version ? `${c.os} ${c.os_version}` : c.os);
  if (c.in_app) {
    parts.push(c.in_app === "other" ? "another app's browser" : `${c.in_app} in-app browser`);
  } else if (c.browser) {
    parts.push(c.browser_version ? `${c.browser} ${c.browser_version}` : c.browser);
  }
  if (c.viewport) parts.push(`${c.viewport.w}×${c.viewport.h}`);
  if (c.standalone) parts.push("home-screen app");
  if (c.cookies === false) parts.push("cookies off");
  return parts.length ? parts.join(" · ") : null;
}
