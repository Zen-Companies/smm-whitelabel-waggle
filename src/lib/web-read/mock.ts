import type { FetchDeps, TransportResponse } from "./fetch-page";

// WEB_READ_MODE=mock (default under Vitest): canned pages instead of the web. A link-in-bio page
// lists a shop, an FAQ and socials; any other site has a home page with a Prices and an FAQ link.
// Tests pass their own `pages`.

export type MockPages = Record<
  string,
  { status?: number; type?: string; body: string; location?: string }
>;

const HOME = `<!doctype html><html><head><title>Home</title><script>var x=1</script></head><body>
<h1>Welcome</h1><p>Fresh bread every morning. Order by DM before 3 PM for next-day pickup.</p>
<nav><a href="/prices">Prices</a> <a href="/faq">FAQ</a> <a href="https://instagram.com/x">Instagram</a></nav>
</body></html>`;
const PRICES = `<html><body><h1>Prices</h1><ul><li>Sourdough loaf: ₱220</li><li>Ensaymada (box of 6): ₱300</li></ul></body></html>`;
const FAQ = `<html><body><h1>FAQ</h1><h2>Do you deliver?</h2><p>Yes, within the city through Lalamove, fee paid by the customer.</p></body></html>`;
const LIST = `<html><body><a href="https://shop.example.com/bundles">Shop: template bundles</a>
<a href="https://shop.example.com/faq">FAQ</a><a href="https://tiktok.com/@x">TikTok</a>
<a href="https://pinterest.com/x">Pinterest</a></body></html>`;
const BUNDLES = `<html><body><h1>Bundles</h1><p>Starter bundle, 30 templates: $12</p><p>Café bundle: $18</p></body></html>`;

function cannedFor(url: URL): { status: number; type: string; body: string; location?: string } {
  if (url.pathname === "/robots.txt") return { status: 404, type: "text/plain", body: "" };
  if (/(^|\.)linktr\.ee$/.test(url.hostname)) return { status: 200, type: "text/html", body: LIST };
  if (url.pathname.startsWith("/bundles")) return { status: 200, type: "text/html", body: BUNDLES };
  if (url.pathname.startsWith("/prices")) return { status: 200, type: "text/html", body: PRICES };
  if (url.pathname.startsWith("/faq")) return { status: 200, type: "text/html", body: FAQ };
  return { status: 200, type: "text/html", body: HOME };
}

const stream = (body: string): AsyncIterable<Uint8Array> => ({
  async *[Symbol.asyncIterator]() {
    yield new TextEncoder().encode(body);
  },
});

export function mockFetchDeps(
  opts: { pages?: MockPages; addresses?: Record<string, string[]> } = {},
): FetchDeps & {
  requests: string[];
} {
  const requests: string[] = [];
  return {
    requests,
    resolve: async (host) => {
      const set = opts.addresses?.[host];
      const list = set ?? ["93.184.216.34"];
      return list.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
    },
    transport: async ({ url }): Promise<TransportResponse> => {
      requests.push(url.href);
      const page = opts.pages ? opts.pages[url.href] : cannedFor(url);
      const p = page ?? { status: 404, type: "text/html", body: "" };
      return {
        status: p.status ?? 200,
        headers: {
          "content-type": "type" in p ? p.type : "text/html; charset=utf-8",
          location: "location" in p ? p.location : undefined,
        },
        body: stream(p.body),
        close: () => undefined,
      };
    },
  };
}
