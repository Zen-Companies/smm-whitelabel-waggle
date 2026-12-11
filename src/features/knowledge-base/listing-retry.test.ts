import { describe, expect, it } from "vitest";
import {
  RETRY_CHECK_EVERY_MS,
  RETRY_WINDOW_MS,
  retryEligible,
  retryReasons,
  type RetryRow,
} from "./listing-retry";

const now = new Date("2026-12-20T12:00:00Z");
const caps = { searches: 2, details: 4 };
const row = (over: Partial<RetryRow> = {}): RetryRow => ({
  state: "skipped",
  skip_reason: "online_only",
  created_at: "2026-12-11T12:00:00Z",
  retried_at: null,
  retry_checked_at: null,
  text_searches: 0,
  details_calls: 0,
  ...over,
});

describe("retryEligible", () => {
  it("skipped (no_query, online_only) or not_found, within 14 days, once, inside the cap", () => {
    expect(retryEligible(row(), now, caps)).toBe(true);
    expect(retryEligible(row({ skip_reason: "no_query" }), now, caps)).toBe(true);
    expect(
      retryEligible(row({ state: "not_found", skip_reason: null, text_searches: 1 }), now, caps),
    ).toBe(true);
  });

  it("never: the owner answered, Google failed, it already retried, too old, no calls left", () => {
    expect(retryEligible(row({ state: "not_me", skip_reason: null }), now, caps)).toBe(false);
    expect(retryEligible(row({ state: "confirmed", skip_reason: null }), now, caps)).toBe(false);
    expect(retryEligible(row({ skip_reason: "failed" }), now, caps)).toBe(false);
    expect(retryEligible(row({ skip_reason: "no_google" }), now, caps)).toBe(false);
    expect(retryEligible(row({ retried_at: "2026-12-15T00:00:00Z" }), now, caps)).toBe(false);
    const old = new Date(now.getTime() - RETRY_WINDOW_MS - 1000).toISOString();
    expect(retryEligible(row({ created_at: old }), now, caps)).toBe(false);
    expect(retryEligible(row({ text_searches: 2 }), now, caps)).toBe(false);
    expect(retryEligible(row({ details_calls: 4 }), now, caps)).toBe(false);
  });

  it("looked at again only every few hours", () => {
    const recent = new Date(now.getTime() - 60_000).toISOString();
    const later = new Date(now.getTime() - RETRY_CHECK_EVERY_MS).toISOString();
    expect(retryEligible(row({ retry_checked_at: recent }), now, caps)).toBe(false);
    expect(retryEligible(row({ retry_checked_at: later }), now, caps)).toBe(true);
  });
});

describe("retryReasons", () => {
  const before = { name: "Zen Marine Charters", city: null, phone: null };

  it("a new city or phone, or a real name instead of a generic one", () => {
    expect(retryReasons(before, { ...before, city: "Miami" })).toEqual(["city"]);
    expect(retryReasons(before, { ...before, phone: "+1 305 555 0142" })).toEqual(["phone"]);
    expect(
      retryReasons(
        { name: "Test Page", city: "Miami", phone: null },
        { name: "Zen Marine Charters", city: "Miami", phone: null },
      ),
    ).toEqual(["name"]);
    expect(
      retryReasons(
        { name: "Zen Marine Charters", city: "Tampa", phone: null },
        { name: "Zen Marine Charters", city: "Miami", phone: null },
      ),
    ).toEqual(["city"]);
  });

  it("nothing new, a name alone, or a generic name: no retry", () => {
    const same = { name: "Zen Marine Charters", city: "Miami", phone: null };
    expect(retryReasons(same, { ...same, name: "Zen Marine Charter LLC" })).toEqual([]);
    expect(retryReasons(before, before)).toEqual([]);
    expect(retryReasons(before, { name: "Test Page", city: "Miami", phone: null })).toEqual([]);
    expect(retryReasons(before, { name: null, city: "Miami", phone: null })).toEqual([]);
  });
});
