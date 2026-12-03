import "server-only";
import type { FunnelSweepDeps } from "./sweep";

// Funnel drop-off alerts (4 Dec): the hourly offer check. gowaggle.ai's homepage has to say what
// the app actually offers new sign-ups (2 Dec: the site said "No card" with no free month while
// the app ran the seasonal free month). A change of verdict is queued in the funnel_alerts outbox
// like any drop-off, so the same delivery loop posts it (retries, dedupe, flood guard).

export const OFFER_PAGE_URL = "https://gowaggle.ai/";
export const OFFER_FETCH_TIMEOUT_MS = 20_000;
export const OFFER_CHECK_EVERY_MS = 60 * 60_000;
const OFFER_STATE = "offer";

export type SignupMode = "free" | "trial";

interface OfferRule {
  phrase: string;
  /** Must the phrase be on the page (true) or absent from it (false)? */
  present: boolean;
  /** "hero": the first <section> only; "page": anywhere. */
  where: "hero" | "page";
  /** Completes "gowaggle.ai is missing "…" while {why}." */
  why: string;
  applies: (mode: SignupMode, seasonalPromoOn: boolean) => boolean;
}

/** The offers the site must reflect. The one place to add a new offer. Phrases are lower-case. */
const OFFER_RULES: readonly OfferRule[] = [
  {
    phrase: "start free",
    present: true,
    where: "page",
    why: "new sign-ups start on Free",
    applies: (mode) => mode === "free",
  },
  {
    phrase: "first month is free",
    present: true,
    where: "hero",
    why: "the seasonal free month is on",
    applies: (_mode, promo) => promo,
  },
  {
    phrase: "no card",
    present: false,
    where: "page",
    why: "new sign-ups start on a free month with a card",
    applies: (mode, promo) => mode === "trial" && !promo,
  },
];

export interface ExpectedOffer {
  /** Anywhere on the page. */
  mustContain: string[];
  /** In the hero (the first <section>). */
  heroMustContain: string[];
  mustNotContain: string[];
}

export function expectedOffer(mode: SignupMode, seasonalPromoOn: boolean): ExpectedOffer {
  const live = OFFER_RULES.filter((r) => r.applies(mode, seasonalPromoOn));
  return {
    mustContain: live.filter((r) => r.present && r.where === "page").map((r) => r.phrase),
    heroMustContain: live.filter((r) => r.present && r.where === "hero").map((r) => r.phrase),
    mustNotContain: live.filter((r) => !r.present).map((r) => r.phrase),
  };
}

export function compareOffer(
  heroText: string,
  pageText: string,
  expected: ExpectedOffer,
): { ok: boolean; missing: string[]; unexpected: string[] } {
  const missing = [
    ...expected.mustContain.filter((p) => !pageText.includes(p)),
    ...expected.heroMustContain.filter((p) => !heroText.includes(p)),
  ];
  const unexpected = expected.mustNotContain.filter((p) => pageText.includes(p));
  return { ok: missing.length === 0 && unexpected.length === 0, missing, unexpected };
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** Visible text: scripts, styles and comments dropped, tags removed, lower-cased, spaces collapsed. */
export function textOf(html: string): string {
  return html
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code =
          e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** The first <section> (gowaggle's hero, `<section id="top">` in app/page.tsx), nested sections included. */
function firstSection(html: string): string | null {
  const start = html.search(/<section\b/i);
  if (start < 0) return null;
  const tag = /<(\/?)section\b[^>]*>/gi;
  tag.lastIndex = start;
  let depth = 0;
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index + m[0].length);
  }
  return html.slice(start);
}

/** Text of the first <section> of the page, lower-cased, tags removed ("" when there is none). */
export function heroTextOf(html: string): string {
  const section = firstSection(html);
  return section === null ? "" : textOf(section);
}

export interface OfferState {
  status: "ok" | "drift";
  checkedAt: string;
  missing: string[];
  unexpected: string[];
}

function parseOfferState(value: unknown): OfferState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if ((v.status !== "ok" && v.status !== "drift") || typeof v.checkedAt !== "string") return null;
  const strings = (x: unknown) => (Array.isArray(x) ? x.filter((s) => typeof s === "string") : []);
  return {
    status: v.status,
    checkedAt: v.checkedAt,
    missing: strings(v.missing),
    unexpected: strings(v.unexpected),
  };
}

export function seasonalPromoOn(
  rows: readonly {
    kind: string;
    enabled: boolean;
    starts_at: string | null;
    ends_at: string | null;
  }[],
  now: Date,
): boolean {
  const t = now.getTime();
  return rows.some(
    (r) =>
      r.kind === "seasonal" &&
      r.enabled &&
      (r.starts_at === null || Date.parse(r.starts_at) <= t) &&
      (r.ends_at === null || Date.parse(r.ends_at) > t),
  );
}

const whyOf = (phrase: string) =>
  OFFER_RULES.find((r) => r.phrase === phrase)?.why ?? "the app says otherwise";

/** The Roam text for a change of verdict. */
export function formatOfferChange(result: {
  ok: boolean;
  missing: string[];
  unexpected: string[];
}): string {
  if (result.ok) return "Offer back in line: gowaggle.ai matches the app again.";
  return [
    ...result.missing.map(
      (p) => `Offer mismatch: gowaggle.ai is missing "${p}" while ${whyOf(p)}.`,
    ),
    ...result.unexpected.map((p) => `Offer mismatch: gowaggle.ai says "${p}" while ${whyOf(p)}.`),
  ].join("\n");
}

async function fetchPage(fetchImpl: typeof fetch): Promise<string | null> {
  try {
    const res = await fetchImpl(OFFER_PAGE_URL, {
      signal: AbortSignal.timeout(OFFER_FETCH_TIMEOUT_MS),
      cache: "no-store",
      headers: { "user-agent": "WaggleOfferCheck/1.0" },
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

/** The app's side: what new sign-ups start on and whether a seasonal promo runs now. null: unreadable. */
async function readAppOffer(
  db: FunnelSweepDeps["db"],
  now: Date,
): Promise<{ mode: SignupMode; promo: boolean } | null> {
  const [settings, promos] = await Promise.all([
    db.from("signup_settings").select("new_signups").eq("id", true).maybeSingle(),
    db
      .from("promotions")
      .select("kind, enabled, starts_at, ends_at")
      .eq("kind", "seasonal")
      .eq("enabled", true),
  ]);
  if (settings.error || promos.error) return null;
  const mode = settings.data?.new_signups;
  if (mode !== "free" && mode !== "trial") return null;
  return { mode, promo: seasonalPromoOn(promos.data ?? [], now) };
}

/**
 * At most once an hour: compare the homepage with the app's offer and queue a post when the
 * verdict changes. "unknown" (site or app unreadable) leaves the state alone and posts nothing.
 */
export async function checkOfferDrift(
  deps: FunnelSweepDeps & { fetchImpl?: typeof fetch },
): Promise<"ok" | "drift" | "unknown" | "skipped"> {
  const { db } = deps;
  const now = deps.now ?? new Date();

  const { data: stateRow, error: stateError } = await db
    .from("funnel_watch_state")
    .select("value")
    .eq("key", OFFER_STATE)
    .maybeSingle();
  if (stateError) throw new Error(`funnel-watch: reading offer failed: ${stateError.message}`);
  const prev = parseOfferState(stateRow?.value);
  if (prev && now.getTime() - Date.parse(prev.checkedAt) < OFFER_CHECK_EVERY_MS) return "skipped";

  const html = await fetchPage(deps.fetchImpl ?? fetch);
  if (html === null) return "unknown";
  const hero = heroTextOf(html);
  if (hero === "") return "unknown";
  const app = await readAppOffer(db, now);
  if (app === null) return "unknown";

  const result = compareOffer(hero, textOf(html), expectedOffer(app.mode, app.promo));
  const status = result.ok ? "ok" : "drift";
  const checkedAt = now.toISOString();

  // Post on a change only. No earlier verdict counts as "ok": a first check that matches is quiet.
  if (status !== (prev?.status ?? "ok")) {
    const { error } = await db.from("funnel_alerts").upsert(
      {
        kind: status === "ok" ? "offer_ok" : "offer_drift",
        subject_key: `offer:${status}:${checkedAt}`,
        payload: { text: formatOfferChange(result) },
      },
      { onConflict: "subject_key", ignoreDuplicates: true },
    );
    if (error) throw new Error(`funnel-watch: queuing the offer alert failed: ${error.message}`);
  }

  const value: OfferState = {
    status,
    checkedAt,
    missing: result.missing,
    unexpected: result.unexpected,
  };
  const { error } = await db
    .from("funnel_watch_state")
    .upsert({ key: OFFER_STATE, value: { ...value }, updated_at: checkedAt });
  if (error) throw new Error(`funnel-watch: writing offer failed: ${error.message}`);
  return status;
}
