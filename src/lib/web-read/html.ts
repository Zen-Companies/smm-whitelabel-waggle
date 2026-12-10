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

/** Longer pages are read up to here (a business page's text is far shorter). */
export const HTML_MAX_CHARS = 300_000;
/** A tag's attributes are looked at up to here (href and aria-label are near the start). */
const ATTRS_MAX_CHARS = 2_000;

const DROP = new Set([
  "script",
  "style",
  "noscript",
  "svg",
  "template",
  "iframe",
  "object",
  "canvas",
  "head",
]);
const BLOCK = new Set([
  "p",
  "div",
  "br",
  "li",
  "ul",
  "ol",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "tr",
  "td",
  "th",
  "table",
  "section",
  "article",
  "header",
  "footer",
  "nav",
  "main",
  "aside",
  "dd",
  "dt",
  "blockquote",
  "pre",
  "hr",
  "form",
  "label",
  "option",
]);

type Token =
  | { kind: "text"; s: string }
  /** Anything from "<" to the next ">"; name is "" when it isn't a named tag. */
  | { kind: "tag"; name: string; close: boolean; attrs: string };

const TAG_NAME = /\/?([a-z][a-z0-9]*)/iy;

/**
 * One pass over the page (staging QA, 10 Dec: the lazy regular expressions before took seconds to
 * minutes on a page of unclosed tags). Comments are dropped, every "<...>" is a tag, the rest is
 * text. Each search starts where the last one ended, or stops for good once it found nothing.
 */
function tokenize(html: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  let commentsClose = true;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      out.push({ kind: "text", s: html.slice(i) });
      break;
    }
    if (lt > i) out.push({ kind: "text", s: html.slice(i, lt) });
    if (commentsClose && html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      if (end >= 0) {
        out.push({ kind: "text", s: " " });
        i = end + 3;
        continue;
      }
      commentsClose = false;
    }
    const gt = html.indexOf(">", lt + 1);
    // No ">" anywhere after: the rest is text (as before: no tag to strip).
    if (gt < 0) {
      out.push({ kind: "text", s: html.slice(lt) });
      break;
    }
    TAG_NAME.lastIndex = lt + 1;
    const m = TAG_NAME.exec(html);
    if (m && m.index === lt + 1) {
      out.push({
        kind: "tag",
        name: m[1].toLowerCase(),
        close: m[0].startsWith("/"),
        attrs: html.slice(
          lt + 1 + m[0].length,
          Math.min(gt, lt + 1 + m[0].length + ATTRS_MAX_CHARS),
        ),
      });
    } else {
      out.push({ kind: "tag", name: "", close: false, attrs: "" });
    }
    i = gt + 1;
  }
  return out;
}

/** For each token, the index of the next closing tag of `name` at or after it (or -1). Linear. */
function nextClosing(tokens: Token[], name: string): Int32Array {
  const next = new Int32Array(tokens.length + 1).fill(-1);
  for (let k = tokens.length - 1; k >= 0; k -= 1) {
    const t = tokens[k];
    next[k] = t.kind === "tag" && t.close && t.name === name ? k : next[k + 1];
  }
  return next;
}

const squash = (s: string) =>
  s
    .split("\n")
    .map((l) => l.replace(/[ \t\f\v ]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");

/** Text of a run of tokens: block tags are line breaks, other tags spaces. */
function tokensText(tokens: Token[], from = 0, to = tokens.length): string {
  const parts: string[] = [];
  for (let k = from; k < to; k += 1) {
    const t = tokens[k];
    parts.push(t.kind === "text" ? t.s : BLOCK.has(t.name) ? "\n" : " ");
  }
  return squash(decodeEntities(parts.join("")));
}

export function htmlToText(html: string, base: string): PageText {
  const all = tokenize(html.slice(0, HTML_MAX_CHARS));
  const closeTitle = nextClosing(all, "title");
  const openTitle = all.findIndex((t) => t.kind === "tag" && !t.close && t.name === "title");
  const titleEnd = openTitle >= 0 ? closeTitle[openTitle + 1] : -1;
  const title =
    titleEnd >= 0 ? tokensText(all, openTitle + 1, titleEnd).slice(0, 200) || null : null;

  // Scripts, styles, the head and other non-text parts, to their closing tag (kept as a tag when
  // it never closes, as before).
  const closers = new Map<string, Int32Array>();
  const body: Token[] = [];
  for (let k = 0; k < all.length; k += 1) {
    const t = all[k];
    if (t.kind === "tag" && !t.close && DROP.has(t.name)) {
      let next = closers.get(t.name);
      if (!next) {
        next = nextClosing(all, t.name);
        closers.set(t.name, next);
      }
      const end = next[k + 1];
      if (end >= 0) {
        body.push({ kind: "text", s: " " });
        k = end;
        continue;
      }
    }
    body.push(t);
  }

  const links: PageLink[] = [];
  const seen = new Set<string>();
  const closeA = nextClosing(body, "a");
  for (let k = 0; k < body.length; k += 1) {
    const t = body[k];
    if (t.kind !== "tag" || t.close || t.name !== "a") continue;
    const end = closeA[k + 1];
    if (end < 0) break;
    const from = k;
    k = end;
    const hrefMatch = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(t.attrs);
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
    const aria = /\baria-label\s*=\s*"([^"]*)"/i.exec(t.attrs)?.[1];
    const label = (tokensText(body, from + 1, end) || decodeEntities(aria ?? ""))
      .replace(/\n/g, " ")
      .slice(0, 120);
    links.push({ href, label });
  }
  return { title, text: tokensText(body), links };
}
