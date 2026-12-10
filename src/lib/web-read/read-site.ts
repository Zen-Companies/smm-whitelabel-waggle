import { fetchPage, type FetchDeps } from "./fetch-page";
import { htmlToText, type PageLink } from "./html";
import { robotsAllows } from "./robots";

// Decision 8 (10 Dec): the bio link plus up to 4 pages it links to (prices, menu, FAQ, booking):
// on the same site, or anywhere a link-in-bio page (Linktree and the like) points. Other social
// sites are skipped. Never a whole-site crawl: 5 pages per business at most, robots.txt respected.

export const MAX_PAGES = 5;
/** Text kept per page for the AI call. */
export const PAGE_TEXT_MAX = 6_000;

/** Pages that are lists of links ("link in bio"). */
const LINK_IN_BIO = [
  "linktr.ee",
  "beacons.ai",
  "lnk.bio",
  "linkin.bio",
  "bio.link",
  "campsite.bio",
  "taplink.cc",
  "taplink.at",
  "solo.to",
  "carrd.co",
  "linkpop.com",
  "msha.ke",
  "hoo.be",
  "komi.io",
  "allmylinks.com",
  "snipfeed.co",
  "linkbio.co",
  "milkshake.app",
];

/** Other social sites: never read (the account itself is read through Zernio). */
const SOCIAL = [
  "instagram.com",
  "facebook.com",
  "fb.com",
  "fb.me",
  "m.me",
  "messenger.com",
  "tiktok.com",
  "x.com",
  "twitter.com",
  "youtube.com",
  "youtu.be",
  "pinterest.com",
  "pin.it",
  "linkedin.com",
  "threads.net",
  "threads.com",
  "snapchat.com",
  "wa.me",
  "whatsapp.com",
  "t.me",
  "telegram.me",
  "discord.gg",
  "discord.com",
  "twitch.tv",
  "spotify.com",
  "open.spotify.com",
  "reddit.com",
  "tumblr.com",
  "vimeo.com",
  "soundcloud.com",
];

const hostOf = (href: string) => {
  try {
    return new URL(href).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};
const onList = (host: string, list: string[]) =>
  list.some((d) => host === d || host.endsWith(`.${d}`)) ||
  // pinterest.ph, pinterest.co.uk …
  (list === SOCIAL && /^([a-z]+\.)?pinterest\.[a-z.]+$/.test(host));

export const isLinkInBio = (href: string) => onList(hostOf(href), LINK_IN_BIO);
export const isSocialSite = (href: string) => onList(hostOf(href), SOCIAL);

/** What a link is likely about, best first; null: not worth one of the 4 pages. */
const WANTED: RegExp[] = [
  /\b(prices?|pricing|rates?|fees?|packages?|bundles?)\b/i,
  /\b(menu|menus|services?|treatments?|products?|catalog(ue)?)\b/i,
  /\b(faqs?|questions|help|info|policies|policy|shipping|delivery|refunds?)\b/i,
  /\b(book|booking|bookings|reserve|reservations?|appointments?|order|orders|shop|store)\b/i,
];

function rank(link: PageLink): number | null {
  let path = "";
  try {
    path = decodeURIComponent(new URL(link.href).pathname);
  } catch {
    path = "";
  }
  const words = `${link.label} ${path.replace(/[/_-]+/g, " ")}`;
  const i = WANTED.findIndex((re) => re.test(words));
  return i === -1 ? null : i;
}

/** Up to `n` links worth reading from a page, best first. Pure. */
export function pickLinks(page: string, links: PageLink[], n: number): PageLink[] {
  const home = hostOf(page);
  const listPage = isLinkInBio(page);
  const scored: { link: PageLink; score: number; order: number }[] = [];
  links.forEach((link, order) => {
    if (isSocialSite(link.href) || link.href === page) return;
    const host = hostOf(link.href);
    if (listPage) {
      // A link-in-bio page: its own links (anywhere but socials). Unlabelled ones last.
      if (host === home) return;
      scored.push({ link, score: rank(link) ?? WANTED.length, order });
      return;
    }
    if (host !== home) return;
    const r = rank(link);
    if (r !== null) scored.push({ link, score: r, order });
  });
  return scored
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .slice(0, n)
    .map((s) => s.link);
}

export interface ReadPage {
  url: string;
  title: string | null;
  text: string;
}

export interface SiteRead {
  start: string;
  linkInBio: boolean;
  pages: ReadPage[];
  /** Hosts of other social sites the page linked to (skipped). */
  skippedSocial: string[];
  /** Why the first page couldn't be read, when it couldn't. */
  failed: string | null;
}

/**
 * `signal`: the whole read's budget (staging QA, 10 Dec). Once it runs out no page is started
 * and the one being read stops; the pages read so far are kept.
 */
export async function readSite(
  deps: FetchDeps,
  start: string,
  opts: { signal?: AbortSignal } = {},
): Promise<SiteRead> {
  const { signal } = opts;
  const out: SiteRead = {
    start,
    linkInBio: isLinkInBio(start),
    pages: [],
    skippedSocial: [],
    failed: null,
  };
  if (isSocialSite(start)) {
    out.failed = "social";
    return out;
  }
  const robots = new Map<string, string | null>();
  const allowed = async (href: string) => {
    const url = new URL(href);
    if (!robots.has(url.origin)) {
      const r = await fetchPage(deps, `${url.origin}/robots.txt`, {
        accept: ["text/plain"],
        maxBytes: 200_000,
        signal,
      });
      // No robots.txt (or none we can read): everything is allowed.
      robots.set(url.origin, r.ok ? r.body : null);
    }
    const txt = robots.get(url.origin);
    return txt == null || robotsAllows(txt, `${url.pathname}${url.search}`);
  };
  type Got = { page: ReadPage; links: PageLink[] } | { page: null; reason: string };
  const read = async (href: string): Promise<Got> => {
    if (!(await allowed(href))) return { page: null, reason: "robots" };
    const r = await fetchPage(deps, href, { signal });
    if (!r.ok) return { page: null, reason: r.reason };
    const parsed = htmlToText(r.body, r.url);
    return {
      page: { url: r.url, title: parsed.title, text: parsed.text.slice(0, PAGE_TEXT_MAX) },
      links: parsed.links,
    };
  };

  const first = await read(start);
  if (!first.page) {
    out.failed = first.reason;
    return out;
  }
  out.pages.push(first.page);
  // A redirect may land on a link-in-bio page (a short link).
  out.linkInBio = out.linkInBio || isLinkInBio(first.page.url);
  out.skippedSocial = [
    ...new Set(first.links.filter((l) => isSocialSite(l.href)).map((l) => hostOf(l.href))),
  ];
  for (const link of pickLinks(first.page.url, first.links, MAX_PAGES - 1)) {
    if (out.pages.length >= MAX_PAGES || signal?.aborted) break;
    const next = await read(link.href);
    if (next.page && !out.pages.some((p) => p.url === next.page?.url)) out.pages.push(next.page);
  }
  return out;
}
