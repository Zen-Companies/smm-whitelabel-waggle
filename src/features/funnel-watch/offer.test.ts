import { describe, expect, it, vi } from "vitest";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  checkOfferDrift,
  compareOffer,
  expectedOffer,
  formatOfferChange,
  heroTextOf,
  OFFER_PAGE_URL,
  seasonalPromoOn,
  textOf,
} from "./offer";

// Funnel drop-off alerts (4 Dec): the hourly offer check, gowaggle.ai's homepage against the app.
// Fixtures are trimmed renders of gowaggle's app/page.tsx Hero (`<section id="top">`), classes
// dropped; the reads and writes against real tables are covered in tests/integration.

/** 2 Dec incident (gowaggle PR #29, no-card start): no free month in the hero. */
const HERO_2_DEC = `<!DOCTYPE html><html><body><header><nav><a href="/">waggle.</a></nav></header>
<main id="main"><section id="top"><div><div><div>New comment on Instagram</div><div>Are you open Sunday?</div></div>
<div><h1><span>AI social media manager for businesses</span><span>Your socials,<br/>handled<span>.</span></span></h1>
<p>Every DM, comment and review, answered from one place.</p>
<div><div><a href="https://app.gowaggle.ai/signup">Start free <span aria-hidden="true">→</span></a>
<p>No card. Connect 1 platform and see what you missed.</p></div><a href="#how-it-works">See how it works</a></div></div></div></section>
<section id="pricing"><h2>Pricing</h2><p>Solo $49 a month.</p></section></main></body></html>`;

/** gowaggle PR #25 (Cyber Monday): the free month pill above the headline. */
const HERO_PR_25 = `<html><body><main><section id="top"><div><div><a href="#bfcm-pass"><span><span>Cyber Monday</span>
<span>Your first month is free on <span>Solo and Team</span></span><span>→</span></span>
<span>Card today, $0 for 30 days. We email you before the first charge.</span></a>
<a href="https://app.gowaggle.ai/refer">Already a customer? Refer a friend and you both get a month free. <span>→</span></a></div>
<h1><span>AI social media manager for businesses</span><span>Your socials,<br/>handled<span>.</span></span></h1>
<div><a href="https://app.gowaggle.ai/signup?plan=solo">Start your free month <span>→</span></a>
<p>Card today, $0 for 30 days. We email you before the first charge.</p></div></div></section></main></body></html>`;

/** gowaggle.ai on 3 Dec (PR #30, Cyber Week back), trimmed: the inbox demo nests a <section>. */
const HERO_3_DEC = `<html><body><main id="main"><section id="top"><div><div><a href="#bfcm-pass"><span><span>Cyber Week</span>
<span>Your first month is free on <span>Solo and Team</span></span><span>→</span></span></a></div>
<h1><span>AI social media manager for businesses</span></h1>
<figure><div role="img" aria-label="A demo of the Waggle inbox"><main><section><div>Hi! Table for 8 this Saturday, 7pm? It&#x27;s for my dad&#x27;s birthday.</div></section></main></div></figure>
<p>Waggle answered <!-- -->14<!-- --> and ignored 2.</p>
<a href="https://app.gowaggle.ai/signup?plan=solo">Start your free month <span>→</span></a></section>
<section id="faq"><p>Is there a card? Yes.</p></section></main>
<script>self.__next_f.push([1,"No card. Connect 1 platform"])</script></body></html>`;

describe("heroTextOf", () => {
  it("is the first <section>'s text, lower-cased, tags removed", () => {
    expect(heroTextOf(HERO_2_DEC)).toContain(
      "start free → no card. connect 1 platform and see what you missed.",
    );
    expect(heroTextOf(HERO_2_DEC)).not.toContain("pricing");
  });
  it("keeps a nested <section> inside the hero and stops at the hero's own end", () => {
    const hero = heroTextOf(HERO_3_DEC);
    expect(hero).toContain("it's for my dad's birthday");
    expect(hero).toContain("waggle answered 14 and ignored 2.");
    expect(hero).toContain("start your free month");
    expect(hero).not.toContain("is there a card");
  });
  it("is empty when the page has no <section>", () => {
    expect(heroTextOf("<html><body><p>Down for maintenance</p></body></html>")).toBe("");
  });
});

describe("textOf", () => {
  it("leaves out scripts (the page's data payload is not what people read)", () => {
    expect(textOf(HERO_3_DEC)).not.toContain("no card");
  });
});

describe("expectedOffer", () => {
  it("free: Start free anywhere", () => {
    expect(expectedOffer("free", false)).toEqual({
      mustContain: ["start free"],
      heroMustContain: [],
      mustNotContain: [],
    });
  });
  it("seasonal promo on: the free month in the hero", () => {
    expect(expectedOffer("trial", true)).toEqual({
      mustContain: [],
      heroMustContain: ["first month is free"],
      mustNotContain: [],
    });
  });
  it("trial without a promo: never 'no card'", () => {
    expect(expectedOffer("trial", false)).toEqual({
      mustContain: [],
      heroMustContain: [],
      mustNotContain: ["no card"],
    });
  });
});

describe("compareOffer", () => {
  it("2 Dec: free mode and the promo on, but the hero has no free month", () => {
    const hero = heroTextOf(HERO_2_DEC);
    expect(hero).toContain("start free → no card. connect 1 platform");
    expect(compareOffer(hero, textOf(HERO_2_DEC), expectedOffer("free", true))).toEqual({
      ok: false,
      missing: ["first month is free"],
      unexpected: [],
    });
  });
  it("PR #25's hero with the promo on matches", () => {
    expect(
      compareOffer(heroTextOf(HERO_PR_25), textOf(HERO_PR_25), expectedOffer("trial", true)),
    ).toEqual({ ok: true, missing: [], unexpected: [] });
  });
  it("the free month only lower on the page doesn't count for the hero", () => {
    const html = `<section id="top"><h1>Your socials, handled.</h1></section><section><p>Your first month is free on Solo and Team</p></section>`;
    expect(
      compareOffer(heroTextOf(html), textOf(html), expectedOffer("trial", true)),
    ).toMatchObject({
      ok: false,
      missing: ["first month is free"],
    });
  });
  it("trial without a promo and a page saying No card", () => {
    expect(
      compareOffer(heroTextOf(HERO_2_DEC), textOf(HERO_2_DEC), expectedOffer("trial", false)),
    ).toEqual({ ok: false, missing: [], unexpected: ["no card"] });
  });
});

describe("seasonalPromoOn", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  const promo = (over: Record<string, unknown> = {}) => ({
    kind: "seasonal",
    enabled: true,
    starts_at: null as string | null,
    ends_at: null as string | null,
    ...over,
  });
  it("an enabled seasonal row with no dates, or inside its dates", () => {
    expect(seasonalPromoOn([promo()], now)).toBe(true);
    expect(
      seasonalPromoOn(
        [promo({ starts_at: "2026-12-03T12:00:00Z", ends_at: "2026-12-03T12:00:01Z" })],
        now,
      ),
    ).toBe(true);
  });
  it("not before it starts, not once it ends, not disabled, not a referral", () => {
    expect(seasonalPromoOn([promo({ starts_at: "2026-12-03T12:00:01Z" })], now)).toBe(false);
    expect(seasonalPromoOn([promo({ ends_at: "2026-12-03T12:00:00Z" })], now)).toBe(false);
    expect(seasonalPromoOn([promo({ enabled: false })], now)).toBe(false);
    expect(seasonalPromoOn([promo({ kind: "referral" })], now)).toBe(false);
    expect(seasonalPromoOn([], now)).toBe(false);
  });
});

describe("formatOfferChange", () => {
  it("names each phrase and why", () => {
    expect(formatOfferChange({ ok: false, missing: ["first month is free"], unexpected: [] })).toBe(
      'Offer mismatch: gowaggle.ai is missing "first month is free" while the seasonal free month is on.',
    );
    expect(formatOfferChange({ ok: false, missing: [], unexpected: ["no card"] })).toBe(
      'Offer mismatch: gowaggle.ai says "no card" while new sign-ups start on a free month with a card.',
    );
    expect(formatOfferChange({ ok: true, missing: [], unexpected: [] })).toBe(
      "Offer back in line: gowaggle.ai matches the app again.",
    );
  });
});

/** Just enough of the service client for checkOfferDrift: reads by eq filters, upserts by key. */
function fakeDb(init: { mode?: string; promos?: Record<string, unknown>[]; offer?: unknown } = {}) {
  const tables: Record<string, Record<string, unknown>[]> = {
    signup_settings: [{ id: true, new_signups: init.mode ?? "free" }],
    promotions: init.promos ?? [],
    funnel_watch_state: init.offer === undefined ? [] : [{ key: "offer", value: init.offer }],
    funnel_alerts: [],
  };
  const writes: { table: string; row: Record<string, unknown> }[] = [];
  const from = (table: string) => {
    const filters: [string, unknown][] = [];
    const rows = () => tables[table].filter((r) => filters.every(([k, v]) => r[k] === v));
    const query = {
      select: () => query,
      eq: (k: string, v: unknown) => {
        filters.push([k, v]);
        return query;
      },
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (resolve: (r: { data: unknown; error: null }) => unknown) =>
        Promise.resolve({ data: rows(), error: null }).then(resolve),
      upsert: async (row: Record<string, unknown>) => {
        writes.push({ table, row });
        const key = table === "funnel_alerts" ? "subject_key" : "key";
        tables[table] = [...tables[table].filter((r) => r[key] !== row[key]), row];
        return { error: null };
      },
    };
    return query;
  };
  return { db: { from } as unknown as ServiceClient, tables, writes };
}

const okPage = (html: string) => vi.fn(async () => new Response(html, { status: 200 }));

const depsFor = (db: ServiceClient, fetchImpl: typeof fetch, now: Date) => ({
  db,
  roam: null,
  target: { userIds: ["U-test"] },
  appUrl: "https://app.test",
  now,
  shouldContinue: () => true,
  fetchImpl,
});

const NOW = new Date("2026-12-03T12:00:00Z");

describe("checkOfferDrift", () => {
  it("a fetch that rejects or returns 500: unknown, state unchanged, nothing queued", async () => {
    const offer = {
      status: "ok",
      checkedAt: "2026-12-03T10:00:00.000Z",
      missing: [],
      unexpected: [],
    };
    for (const fetchImpl of [
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
      vi.fn(async () => new Response("oops", { status: 500 })),
    ]) {
      const { db, tables, writes } = fakeDb({
        offer,
        promos: [{ kind: "seasonal", enabled: true, starts_at: null, ends_at: null }],
      });
      expect(await checkOfferDrift(depsFor(db, fetchImpl as unknown as typeof fetch, NOW))).toBe(
        "unknown",
      );
      expect(fetchImpl).toHaveBeenCalledWith(OFFER_PAGE_URL, expect.anything());
      expect(writes).toEqual([]);
      expect(tables.funnel_watch_state).toEqual([{ key: "offer", value: offer }]);
      expect(tables.funnel_alerts).toEqual([]);
    }
  });

  it("2 Dec drift is queued once; a second call within the hour is skipped", async () => {
    const { db, tables } = fakeDb({
      mode: "free",
      promos: [{ kind: "seasonal", enabled: true, starts_at: null, ends_at: null }],
    });
    const fetchImpl = okPage(HERO_2_DEC);
    const deps = depsFor(db, fetchImpl as unknown as typeof fetch, NOW);

    expect(await checkOfferDrift(deps)).toBe("drift");
    expect(tables.funnel_alerts).toEqual([
      {
        kind: "offer_drift",
        subject_key: `offer:drift:${NOW.toISOString()}`,
        payload: {
          text: 'Offer mismatch: gowaggle.ai is missing "first month is free" while the seasonal free month is on.',
        },
      },
    ]);
    expect(tables.funnel_watch_state[0]).toMatchObject({
      key: "offer",
      value: {
        status: "drift",
        checkedAt: NOW.toISOString(),
        missing: ["first month is free"],
        unexpected: [],
      },
    });

    const later = new Date(NOW.getTime() + 59 * 60_000);
    expect(await checkOfferDrift({ ...deps, now: later })).toBe("skipped");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(tables.funnel_alerts).toHaveLength(1);
  });

  it("posts only on a change: drift stays quiet, back in line is queued", async () => {
    const drift = {
      status: "drift",
      checkedAt: "2026-12-03T10:00:00.000Z",
      missing: ["first month is free"],
      unexpected: [],
    };
    const promos = [{ kind: "seasonal", enabled: true, starts_at: null, ends_at: null }];

    const still = fakeDb({ mode: "trial", promos, offer: drift });
    expect(
      await checkOfferDrift(depsFor(still.db, okPage(HERO_2_DEC) as unknown as typeof fetch, NOW)),
    ).toBe("drift");
    expect(still.tables.funnel_alerts).toEqual([]);
    expect(still.tables.funnel_watch_state[0]).toMatchObject({
      value: { checkedAt: NOW.toISOString() },
    });

    const fixed = fakeDb({ mode: "trial", promos, offer: drift });
    expect(
      await checkOfferDrift(depsFor(fixed.db, okPage(HERO_PR_25) as unknown as typeof fetch, NOW)),
    ).toBe("ok");
    expect(fixed.tables.funnel_alerts).toEqual([
      {
        kind: "offer_ok",
        subject_key: `offer:ok:${NOW.toISOString()}`,
        payload: { text: "Offer back in line: gowaggle.ai matches the app again." },
      },
    ]);
  });

  it("a first check that matches is quiet", async () => {
    const { db, tables } = fakeDb({
      mode: "trial",
      promos: [{ kind: "seasonal", enabled: true, starts_at: null, ends_at: null }],
    });
    expect(
      await checkOfferDrift(depsFor(db, okPage(HERO_PR_25) as unknown as typeof fetch, NOW)),
    ).toBe("ok");
    expect(tables.funnel_alerts).toEqual([]);
    expect(tables.funnel_watch_state[0]).toMatchObject({ value: { status: "ok" } });
  });

  it("a page with no <section> is unknown, not drift", async () => {
    const { db, writes } = fakeDb({ mode: "free" });
    const page = okPage("<html><body><p>Down for maintenance</p></body></html>");
    expect(await checkOfferDrift(depsFor(db, page as unknown as typeof fetch, NOW))).toBe(
      "unknown",
    );
    expect(writes).toEqual([]);
  });
});
