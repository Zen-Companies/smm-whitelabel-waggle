// A page's text and links, without running anything: scripts, styles and other non-text parts
// are dropped, block tags become line breaks, entities are decoded. No JavaScript rendering, so a
// page built only in the browser comes back nearly empty (board: accepted). Pure.

export interface PageLink {
  href: string;
  label: string;
}

export interface PageText {
  title: string | null;
  text: string;
  links: PageLink[];
}

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  middot: "·",
  bull: "•",
  peso: "₱",
  euro: "€",
  pound: "£",
  yen: "¥",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ";
    }
    return NAMED[code.toLowerCase()] ?? whole;
  });
}

const DROP = /<(script|style|noscript|svg|template|iframe|object|canvas|head)\b[\s\S]*?<\/\1\s*>/gi;
const BLOCK =
  /<\/?(p|div|br|li|ul|ol|h[1-6]|tr|td|th|table|section|article|header|footer|nav|main|aside|dd|dt|blockquote|pre|hr|form|label|option)\b[^>]*>/gi;

const squash = (s: string) =>
  s
    .split("\n")
    .map((l) => l.replace(/[ \t\f\v ]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");

/** Text of one HTML fragment (no tags). */
function fragmentText(html: string): string {
  return squash(decodeEntities(html.replace(BLOCK, "\n").replace(/<[^>]*>/g, " ")));
}

export function htmlToText(html: string, base: string): PageText {
  const noComments = html.replace(/<!--[\s\S]*?-->/g, " ");
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(noComments);
  const title = titleMatch ? fragmentText(titleMatch[1]).slice(0, 200) || null : null;
  const body = noComments.replace(DROP, " ");
  const links: PageLink[] = [];
  const seen = new Set<string>();
  for (const m of body.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const hrefMatch = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[1]);
    const raw = decodeEntities(hrefMatch?.[2] ?? hrefMatch?.[3] ?? hrefMatch?.[4] ?? "").trim();
    if (!raw) continue;
    let href: string;
    try {
      href = new URL(raw, base).href;
    } catch {
      continue;
    }
    if (!/^https?:/i.test(href) || seen.has(href)) continue;
    seen.add(href);
    const aria = /\baria-label\s*=\s*"([^"]*)"/i.exec(m[1])?.[1];
    const label = (fragmentText(m[2]) || decodeEntities(aria ?? ""))
      .replace(/\n/g, " ")
      .slice(0, 120);
    links.push({ href, label });
  }
  return { title, text: fragmentText(body), links };
}
