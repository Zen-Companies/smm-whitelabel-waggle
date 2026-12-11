import "server-only";
import type { FetchDeps } from "./fetch-page";
import { mockFetchDeps } from "./mock";
import { nodeResolver, nodeTransport } from "./node-transport";
import { readSite, type SiteRead } from "./read-site";

// The website reader (board RKnowFaster, approved 10 Dec). Server-only: it opens pages the owner
// or their bio named, through the SSRF guard in fetch-page.ts. WEB_READ_MODE=mock reads canned
// pages (local and tests, rule 14).

export { isBlockedAddress } from "./ip-guard";
export { checkUrl, normaliseTypedUrl } from "./url-guard";
export { robotsAllows, WAGGLE_BOT } from "./robots";
export { htmlToText } from "./html";
export { fetchPage, MAX_REDIRECTS, PAGE_MAX_BYTES, PAGE_TIMEOUT_MS } from "./fetch-page";
export type { FetchDeps, FetchResult, Resolver, Transport } from "./fetch-page";
export { isLinkInBio, isSocialSite, MAX_PAGES, pickLinks, readSite } from "./read-site";
export type { ReadPage, SiteRead } from "./read-site";
export { mockFetchDeps } from "./mock";

export function resolveWebReadMode(env: Record<string, string | undefined>): "mock" | "live" {
  const raw = env.WEB_READ_MODE?.trim().toLowerCase();
  if (raw && raw !== "mock" && raw !== "live") {
    throw new Error(`WEB_READ_MODE must be "mock" or "live", got "${raw}"`);
  }
  const mode = raw || (env.VITEST ? "mock" : "live");
  if (mode === "mock" && env.VERCEL_ENV === "production") {
    throw new Error("WEB_READ_MODE=mock is not allowed in production");
  }
  return mode as "mock" | "live";
}

export function getFetchDeps(): FetchDeps {
  return resolveWebReadMode(process.env) === "mock"
    ? mockFetchDeps()
    : { resolve: nodeResolver, transport: nodeTransport };
}

/** Reads a business's website or link in bio (5 pages at most). */
export function readWebsite(start: string, deps: FetchDeps = getFetchDeps()): Promise<SiteRead> {
  return readSite(deps, start);
}
