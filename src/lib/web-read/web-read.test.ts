import { describe, expect, it } from "vitest";
import { fetchPage, MAX_REDIRECTS, type TransportResponse } from "./fetch-page";
import { htmlToText } from "./html";
import { isBlockedAddress } from "./ip-guard";
import { mockFetchDeps } from "./mock";
import { isLinkInBio, isSocialSite, pickLinks, readSite } from "./read-site";
import { robotsAllows, robotsPatternMatches } from "./robots";
import { checkUrl, normaliseTypedUrl } from "./url-guard";

describe("isBlockedAddress", () => {
  it.each([
    "127.0.0.1",
    "127.8.8.8",
    "10.0.0.5",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "198.18.0.1",
    "::",
    "::1",
    "0:0:0:0:0:0:0:1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:169.254.169.254",
    "::127.0.0.1",
    "64:ff9b::10.0.0.1",
    "fd00:ec2::254",
    "fc00::1",
    "fe80::1",
    "fe80::1%eth0",
    "ff02::1",
    "2001:db8::1",
    "not-an-ip",
  ])("refuses %s", (ip) => {
    expect(isBlockedAddress(ip)).toBe(true);
  });
  it.each(["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700::6810:84e5", "::ffff:8.8.8.8"])(
    "allows %s",
    (ip) => {
      expect(isBlockedAddress(ip)).toBe(false);
    },
  );
});

describe("checkUrl", () => {
  it("http and https on the default ports only", () => {
    expect(checkUrl("https://sunnyside.ph/menu").ok).toBe(true);
    expect(checkUrl("http://sunnyside.ph:80/").ok).toBe(true);
    expect(checkUrl("https://sunnyside.ph:443/").ok).toBe(true);
    expect(checkUrl("https://sunnyside.ph:8443/")).toEqual({ ok: false, reason: "port" });
    expect(checkUrl("http://sunnyside.ph:22/")).toEqual({ ok: false, reason: "port" });
    expect(checkUrl("ftp://sunnyside.ph/")).toEqual({ ok: false, reason: "scheme" });
    expect(checkUrl("file:///etc/passwd")).toEqual({ ok: false, reason: "scheme" });
    expect(checkUrl("javascript:alert(1)")).toEqual({ ok: false, reason: "scheme" });
  });
  it("no IP-address hosts, local names or passwords", () => {
    expect(checkUrl("http://127.0.0.1/")).toEqual({ ok: false, reason: "ip_host" });
    expect(checkUrl("http://[::1]/")).toEqual({ ok: false, reason: "ip_host" });
    expect(checkUrl("http://2130706433/")).toEqual({ ok: false, reason: "ip_host" });
    expect(checkUrl("http://0x7f000001/")).toEqual({ ok: false, reason: "ip_host" });
    expect(checkUrl("http://localhost/")).toEqual({ ok: false, reason: "local_host" });
    expect(checkUrl("http://metadata.google.internal/")).toEqual({
      ok: false,
      reason: "local_host",
    });
    expect(checkUrl("https://user:pw@sunnyside.ph/")).toEqual({
      ok: false,
      reason: "credentials",
    });
  });
  it("what the owner typed", () => {
    expect(normaliseTypedUrl("linktr.ee/beasnails")).toBe("https://linktr.ee/beasnails");
    expect(normaliseTypedUrl("  https://sunnyside.ph ")).toBe("https://sunnyside.ph/");
    expect(normaliseTypedUrl("localhost:3000")).toBeNull();
    expect(normaliseTypedUrl("two words")).toBeNull();
    expect(normaliseTypedUrl("")).toBeNull();
  });
});

describe("fetchPage", () => {
  const html = { type: "text/html", body: "<p>Hi</p>" };
  it("reads an html page", async () => {
    const deps = mockFetchDeps({ pages: { "https://ok.example.com/": html } });
    const r = await fetchPage(deps, "https://ok.example.com/");
    expect(r).toMatchObject({ ok: true, body: "<p>Hi</p>", contentType: "text/html" });
  });
  it("refuses a host that resolves to a private address", async () => {
    const deps = mockFetchDeps({
      pages: { "https://evil.example.com/": html },
      addresses: { "evil.example.com": ["10.0.0.7"] },
    });
    expect(await fetchPage(deps, "https://evil.example.com/")).toMatchObject({
      ok: false,
      reason: "blocked_address",
    });
    expect(deps.requests).toEqual([]);
  });
  it("refuses a host with one public and one private address", async () => {
    const deps = mockFetchDeps({
      pages: { "https://mixed.example.com/": html },
      addresses: { "mixed.example.com": ["93.184.216.34", "::1"] },
    });
    expect(await fetchPage(deps, "https://mixed.example.com/")).toMatchObject({
      ok: false,
      reason: "blocked_address",
    });
  });
  it("refuses IPv6 loopback and metadata answers", async () => {
    for (const ip of ["::1", "fd00:ec2::254", "169.254.169.254", "::ffff:127.0.0.1"]) {
      const deps = mockFetchDeps({
        pages: { "https://v6.example.com/": html },
        addresses: { "v6.example.com": [ip] },
      });
      expect((await fetchPage(deps, "https://v6.example.com/")).ok).toBe(false);
    }
  });
  it("checks every redirect, and refuses one into a private address", async () => {
    const deps = mockFetchDeps({
      pages: {
        "https://short.example.com/x": {
          type: "text/html",
          body: "",
          status: 302,
          location: "https://inside.example.com/admin",
        } as never,
        "https://inside.example.com/admin": html,
      },
      addresses: { "inside.example.com": ["192.168.0.10"] },
    });
    expect(await fetchPage(deps, "https://short.example.com/x")).toMatchObject({
      ok: false,
      reason: "blocked_address",
    });
    expect(deps.requests).toEqual(["https://short.example.com/x"]);
  });
  it("refuses a redirect to an IP address, an odd port or another scheme", async () => {
    for (const location of [
      "http://169.254.169.254/latest/meta-data",
      "https://a.example.com:8080/",
      "file:///etc/passwd",
    ]) {
      const deps = mockFetchDeps({
        pages: {
          "https://r.example.com/": { type: "text/html", body: "", status: 301, location } as never,
        },
      });
      expect((await fetchPage(deps, "https://r.example.com/")).ok).toBe(false);
    }
  });
  it(`follows at most ${MAX_REDIRECTS} redirects`, async () => {
    const hop = (n: number) => `https://hop.example.com/${n}`;
    const pages: Record<string, never> = {};
    for (let i = 0; i < 6; i += 1) {
      pages[hop(i)] = { type: "text/html", body: "", status: 302, location: hop(i + 1) } as never;
    }
    const deps = mockFetchDeps({ pages });
    expect(await fetchPage(deps, hop(0))).toMatchObject({
      ok: false,
      reason: "too_many_redirects",
    });
    expect(deps.requests).toHaveLength(MAX_REDIRECTS + 1);
  });
  it("only text/html", async () => {
    const deps = mockFetchDeps({
      pages: {
        "https://pdf.example.com/menu.pdf": { type: "application/pdf", body: "%PDF" },
        "https://img.example.com/a.png": { type: "image/png", body: "x" },
      },
    });
    expect(await fetchPage(deps, "https://pdf.example.com/menu.pdf")).toMatchObject({
      ok: false,
      reason: "content_type",
    });
    expect((await fetchPage(deps, "https://img.example.com/a.png")).ok).toBe(false);
  });
  it("stops at 1 MB", async () => {
    const big = "a".repeat(1_500_000);
    const deps = mockFetchDeps({
      pages: { "https://big.example.com/": { type: "text/html", body: big } },
    });
    const r = await fetchPage(deps, "https://big.example.com/");
    expect(r.ok && r.body.length).toBe(1_000_000);
    expect(r.ok && r.truncated).toBe(true);
  });
  it("gives up after the time limit", async () => {
    const deps = {
      resolve: async () => [{ address: "93.184.216.34", family: 4 as const }],
      transport: ({ signal }: { signal: AbortSignal }) =>
        new Promise<TransportResponse>((_, reject) =>
          signal.addEventListener("abort", () => reject(new Error("aborted"))),
        ),
    };
    const r = await fetchPage(deps, "https://slow.example.com/", { timeoutMs: 20 });
    expect(r).toMatchObject({ ok: false, reason: "timeout" });
  });
  it("a DNS failure is a refusal, not a throw", async () => {
    const deps = mockFetchDeps();
    deps.resolve = async () => {
      throw new Error("ENOTFOUND");
    };
    expect(await fetchPage(deps, "https://gone.example.com/")).toMatchObject({
      ok: false,
      reason: "dns",
    });
  });
});

describe("robotsAllows", () => {
  const txt = `User-agent: *\nDisallow: /private\nAllow: /private/menu\n\nUser-agent: BadBot\nDisallow: /`;
  it("follows the * group, longest rule wins", () => {
    expect(robotsAllows(txt, "/menu")).toBe(true);
    expect(robotsAllows(txt, "/private/x")).toBe(false);
    expect(robotsAllows(txt, "/private/menu")).toBe(true);
  });
  it("a WaggleBot group overrides *", () => {
    expect(robotsAllows(`User-agent: *\nAllow: /\nUser-agent: WaggleBot\nDisallow: /`, "/")).toBe(
      false,
    );
    expect(robotsAllows(`User-agent: *\nDisallow: /\n`, "/prices")).toBe(false);
    expect(robotsAllows(`User-agent: *\nDisallow:\n`, "/prices")).toBe(true);
    expect(robotsAllows(`User-agent: *\nDisallow: /*.pdf$\n`, "/menu.pdf")).toBe(false);
    expect(robotsAllows(`User-agent: *\nDisallow: /*.pdf$\n`, "/menu.pdf?x")).toBe(true);
  });
  it("matches * and $ like the rules say", () => {
    expect(robotsPatternMatches("/", "/anything")).toBe(true);
    expect(robotsPatternMatches("*", "/x")).toBe(true);
    expect(robotsPatternMatches("/a$", "/a")).toBe(true);
    expect(robotsPatternMatches("/a$", "/ab")).toBe(false);
    expect(robotsPatternMatches("/a*b*b$", "/abb")).toBe(true);
    expect(robotsPatternMatches("/a*b*b$", "/ab")).toBe(false);
    expect(robotsPatternMatches("/*/menu", "/en/menu/today")).toBe(true);
    expect(robotsPatternMatches("/*/menu", "/menu")).toBe(false);
    expect(robotsPatternMatches("/fish*.php", "/fishheads/catfish.php?x")).toBe(true);
    expect(robotsPatternMatches("/fish*.php", "/Fish.PHP")).toBe(false);
    expect(robotsPatternMatches("/*.php$", "/filename.php/")).toBe(false);
  });
  it("a rule with many * against a long path finishes fast (no regex backtracking)", () => {
    const rule = `/${"a*".repeat(400)}b`;
    const txt = `User-agent: *\nDisallow: ${rule}\nDisallow: ${rule}$\n`;
    const path = `/${"a".repeat(5_000)}`;
    const start = performance.now();
    expect(robotsAllows(txt, path)).toBe(true);
    expect(performance.now() - start).toBeLessThan(200);
  });
  it("ignores rules past the caps", () => {
    expect(
      robotsAllows(`User-agent: *\nDisallow: /${"x".repeat(2_000)}\n`, `/${"x".repeat(2_000)}`),
    ).toBe(true);
  });
});

describe("htmlToText", () => {
  it("keeps text and link labels, drops scripts and styles", () => {
    const p = htmlToText(
      `<html><head><title>Sunny &amp; Co</title><style>p{}</style></head><body><script>alert("x")</script><p>Latte&nbsp;&#8369;180</p><a href="/faq">FAQ</a><a href="mailto:a@b.c">Mail</a></body></html>`,
      "https://sunny.example.com/",
    );
    expect(p.title).toBe("Sunny & Co");
    expect(p.text).toContain("Latte ₱180");
    expect(p.text).not.toContain("alert");
    expect(p.links).toEqual([{ href: "https://sunny.example.com/faq", label: "FAQ" }]);
  });
  it("drops comments, keeps an unclosed script's text, and labels links from aria-label", () => {
    const p = htmlToText(
      `<!-- hidden --><p>Open <b>daily</b></p><a href="/a" aria-label="Book"><img></a><div>after</div><script>never closed`,
      "https://sunny.example.com/",
    );
    expect(p.title).toBeNull();
    expect(p.text).toBe("Open daily\nafter\nnever closed");
    expect(p.links).toEqual([{ href: "https://sunny.example.com/a", label: "Book" }]);
  });
  it("a big page of unclosed tags finishes fast (one pass, no regex backtracking)", () => {
    const pages = [
      "<script>".repeat(40_000),
      "<a href=/x>".repeat(30_000),
      "<!--".repeat(80_000),
      "<".repeat(300_000),
      `<a ${'aria-label="'.repeat(30_000)}>`,
      "<title>".repeat(40_000),
      "x".repeat(1_000_000) + "<a href=/y>",
    ];
    for (const html of pages) {
      const start = performance.now();
      htmlToText(html, "https://sunny.example.com/");
      expect(performance.now() - start).toBeLessThan(500);
    }
  });
  it("reads only the first part of a huge page", () => {
    const p = htmlToText(`${"a ".repeat(200_000)}<p>tail`, "https://sunny.example.com/");
    expect(p.text).not.toContain("tail");
  });
});

describe("which pages", () => {
  it("knows link-in-bio pages and other socials", () => {
    expect(isLinkInBio("https://linktr.ee/pixelandpine")).toBe(true);
    expect(isLinkInBio("https://sunnyside.ph/")).toBe(false);
    expect(isSocialSite("https://www.instagram.com/x")).toBe(true);
    expect(isSocialSite("https://pinterest.ph/x")).toBe(true);
    expect(isSocialSite("https://etsy.com/shop/x")).toBe(false);
  });
  it("a site: same-site prices, menu, FAQ and booking pages, best first", () => {
    const links = [
      { href: "https://sunnyside.ph/about", label: "About us" },
      { href: "https://sunnyside.ph/book", label: "Book a table" },
      { href: "https://sunnyside.ph/menu", label: "Menu" },
      { href: "https://other.ph/prices", label: "Prices" },
      { href: "https://sunnyside.ph/faq", label: "FAQ" },
      { href: "https://instagram.com/sunny", label: "Prices on IG" },
    ];
    expect(pickLinks("https://sunnyside.ph/", links, 4).map((l) => l.href)).toEqual([
      "https://sunnyside.ph/menu",
      "https://sunnyside.ph/faq",
      "https://sunnyside.ph/book",
    ]);
  });
  it("a link-in-bio page: its links anywhere but socials", () => {
    const links = [
      { href: "https://tiktok.com/@p", label: "TikTok" },
      { href: "https://etsy.com/shop/p", label: "Etsy shop" },
      { href: "https://p.example.com/faq", label: "FAQ" },
      { href: "https://linktr.ee/other", label: "Other" },
    ];
    // FAQ ranks above a shop; the list page's own links (linktr.ee/other) aren't read.
    expect(pickLinks("https://linktr.ee/p", links, 4).map((l) => l.href)).toEqual([
      "https://p.example.com/faq",
      "https://etsy.com/shop/p",
    ]);
  });
});

describe("readSite", () => {
  it("reads the home page and the pages it links to, 5 at most", async () => {
    const deps = mockFetchDeps();
    const r = await readSite(deps, "https://sunnyside.example.com/");
    expect(r.failed).toBeNull();
    expect(r.pages.map((p) => p.url)).toEqual([
      "https://sunnyside.example.com/",
      "https://sunnyside.example.com/prices",
      "https://sunnyside.example.com/faq",
    ]);
    expect(r.skippedSocial).toEqual(["instagram.com"]);
  });
  it("stops when the read's budget runs out", async () => {
    const r = await readSite(mockFetchDeps(), "https://sunnyside.example.com/", {
      signal: AbortSignal.abort(),
    });
    expect(r.pages).toEqual([]);
    expect(r.failed).toBe("timeout");
  });
  it("a Linktree: the shop and FAQ, socials skipped", async () => {
    const r = await readSite(mockFetchDeps(), "https://linktr.ee/pixelandpine");
    expect(r.linkInBio).toBe(true);
    expect(r.pages.map((p) => p.url)).toContain("https://shop.example.com/bundles");
    expect(r.skippedSocial).toEqual(["tiktok.com", "pinterest.com"]);
  });
  it("never more than 5 pages", async () => {
    const links = Array.from(
      { length: 10 },
      (_, i) => `<a href="/prices-${i}">Prices ${i}</a>`,
    ).join("");
    const pages: Record<string, { type: string; body: string }> = {
      "https://many.example.com/": { type: "text/html", body: links },
    };
    for (let i = 0; i < 10; i += 1) {
      pages[`https://many.example.com/prices-${i}`] = { type: "text/html", body: "<p>x</p>" };
    }
    const deps = mockFetchDeps({ pages });
    const r = await readSite(deps, "https://many.example.com/");
    expect(r.pages).toHaveLength(5);
  });
  it("respects robots.txt", async () => {
    const deps = mockFetchDeps({
      pages: {
        "https://shy.example.com/robots.txt": {
          type: "text/plain",
          body: "User-agent: *\nDisallow: /",
        },
        "https://shy.example.com/": { type: "text/html", body: "<p>hi</p>" },
      },
    });
    const r = await readSite(deps, "https://shy.example.com/");
    expect(r.failed).toBe("robots");
    expect(deps.requests).toEqual(["https://shy.example.com/robots.txt"]);
  });
  it("never reads a social site", async () => {
    const deps = mockFetchDeps();
    expect((await readSite(deps, "https://instagram.com/x")).failed).toBe("social");
    expect(deps.requests).toEqual([]);
  });
});
