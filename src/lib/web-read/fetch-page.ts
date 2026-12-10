import { isBlockedAddress } from "./ip-guard";
import { checkUrl, type UrlRefusal } from "./url-guard";
import { WAGGLE_BOT } from "./robots";

// One page, safely (board RKnowFaster, "What the app needs" 3): the URL is checked, its host is
// resolved and every address must be public, and the connection goes to the address that was
// checked (so DNS can't change in between). At most 3 redirects, each checked the same way.
// 5 s, 1 MB, and only the content types asked for. Server-only callers; pure apart from the
// injected resolver and transport (tests never touch the network).

export const PAGE_TIMEOUT_MS = 5_000;
export const PAGE_MAX_BYTES = 1_000_000;
export const MAX_REDIRECTS = 3;
export const USER_AGENT = `Mozilla/5.0 (compatible; ${WAGGLE_BOT}/1.0; +https://gowaggle.ai/bot)`;

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

export interface TransportResponse {
  status: number;
  /** Lower-cased header names. */
  headers: Record<string, string | undefined>;
  body: AsyncIterable<Uint8Array>;
  /** Stops reading (and closes the socket). */
  close: () => void;
}

/** Opens `url`, connecting to `address` (already checked), never resolving the host again. */
export type Transport = (req: {
  url: URL;
  address: ResolvedAddress;
  signal: AbortSignal;
  headers: Record<string, string>;
}) => Promise<TransportResponse>;

export interface FetchDeps {
  resolve: Resolver;
  transport: Transport;
}

export type FetchRefusal =
  | UrlRefusal
  | "dns"
  | "blocked_address"
  | "too_many_redirects"
  | "status"
  | "content_type"
  | "timeout"
  | "network";

export type FetchResult =
  | { ok: true; url: string; contentType: string; body: string; truncated: boolean }
  | { ok: false; reason: FetchRefusal; url: string; status?: number };

/** Resolves a host and refuses it unless every address is public; the first one is used. */
export async function safeAddress(
  resolve: Resolver,
  hostname: string,
): Promise<ResolvedAddress | "dns" | "blocked_address"> {
  let addresses: ResolvedAddress[];
  try {
    addresses = await resolve(hostname);
  } catch {
    return "dns";
  }
  if (addresses.length === 0) return "dns";
  // All of them: a host answering with one public and one private address is refused.
  if (addresses.some((a) => isBlockedAddress(a.address))) return "blocked_address";
  return addresses[0];
}

const contentTypeOf = (h: string | undefined) => (h ?? "").split(";")[0].trim().toLowerCase();

export async function fetchPage(
  deps: FetchDeps,
  start: string,
  opts: {
    accept?: string[];
    timeoutMs?: number;
    maxBytes?: number;
    /** The whole read's budget (website-run): stops this page too when it runs out. */
    signal?: AbortSignal;
  } = {},
): Promise<FetchResult> {
  const accept = opts.accept ?? ["text/html", "application/xhtml+xml"];
  const maxBytes = opts.maxBytes ?? PAGE_MAX_BYTES;
  const timeout = AbortSignal.timeout(opts.timeoutMs ?? PAGE_TIMEOUT_MS);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  if (signal.aborted) return { ok: false, reason: "timeout", url: start };
  let current = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const checked = checkUrl(current);
    if (!checked.ok) return { ok: false, reason: checked.reason, url: current };
    const url = checked.url;
    const address = await safeAddress(deps.resolve, url.hostname.replace(/^\[|\]$/g, ""));
    if (typeof address === "string") return { ok: false, reason: address, url: url.href };
    let res: TransportResponse;
    try {
      res = await deps.transport({
        url,
        address,
        signal,
        headers: {
          "user-agent": USER_AGENT,
          accept: accept.join(", "),
          "accept-language": "en",
        },
      });
    } catch {
      return { ok: false, reason: signal.aborted ? "timeout" : "network", url: url.href };
    }
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      res.close();
      if (hop === MAX_REDIRECTS) return { ok: false, reason: "too_many_redirects", url: url.href };
      try {
        current = new URL(res.headers.location, url).href;
      } catch {
        return { ok: false, reason: "invalid", url: url.href };
      }
      continue;
    }
    if (res.status < 200 || res.status >= 300) {
      res.close();
      return { ok: false, reason: "status", url: url.href, status: res.status };
    }
    const type = contentTypeOf(res.headers["content-type"]);
    if (!accept.includes(type)) {
      res.close();
      return { ok: false, reason: "content_type", url: url.href };
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    let truncated = false;
    try {
      for await (const chunk of res.body) {
        const room = maxBytes - size;
        if (chunk.byteLength >= room) {
          chunks.push(chunk.subarray(0, room));
          size = maxBytes;
          truncated = true;
          break;
        }
        chunks.push(chunk);
        size += chunk.byteLength;
      }
    } catch {
      return { ok: false, reason: signal.aborted ? "timeout" : "network", url: url.href };
    } finally {
      res.close();
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
      bytes.set(c, at);
      at += c.byteLength;
    }
    return {
      ok: true,
      url: url.href,
      contentType: type,
      body: new TextDecoder("utf-8", { fatal: false }).decode(bytes),
      truncated,
    };
  }
  return { ok: false, reason: "too_many_redirects", url: current };
}
