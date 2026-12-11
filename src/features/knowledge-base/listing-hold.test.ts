import { describe, expect, it } from "vitest";
import { LISTING_WAIT_MS, listingHold, searchIsLate } from "./listing-hold";

const now = new Date("2026-12-11T08:25:10Z");
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
const base = { onboardingOpen: true, now };

describe("listingHold (the reading screen waits for the Google search)", () => {
  it("pending while searching or waiting for the posts, the read not done yet", () => {
    expect(listingHold({ ...base, state: "searching", readyAt: null })).toBe("pending");
  });
  it("pending for up to 20 s after the read is done", () => {
    expect(listingHold({ ...base, state: "searching", readyAt: ago(0) })).toBe("pending");
    expect(listingHold({ ...base, state: "searching", readyAt: ago(LISTING_WAIT_MS - 1) })).toBe(
      "pending",
    );
  });
  it("the 20 s timeout: go", () => {
    expect(listingHold({ ...base, state: "searching", readyAt: ago(LISTING_WAIT_MS) })).toBe("go");
  });
  it("no row yet right after a first connect counts as pending (onboarding only)", () => {
    expect(listingHold({ ...base, state: null, readyAt: ago(1000) })).toBe("pending");
    expect(listingHold({ ...base, state: null, readyAt: ago(LISTING_WAIT_MS) })).toBe("go");
    expect(listingHold({ ...base, onboardingOpen: false, state: null, readyAt: null })).toBe("go");
  });
  it("asking: Is this you? (held until answered)", () => {
    expect(listingHold({ ...base, state: "asking", readyAt: ago(60_000) })).toBe("asking");
  });
  it("ended: go", () => {
    for (const state of ["not_found", "skipped", "confirmed", "not_me"]) {
      expect(listingHold({ ...base, state, readyAt: ago(1000) })).toBe("go");
    }
  });
  it("a search is late once the wait is over, never while reading", () => {
    expect(searchIsLate(null, now)).toBe(false);
    expect(searchIsLate(ago(LISTING_WAIT_MS - 1), now)).toBe(false);
    expect(searchIsLate(ago(LISTING_WAIT_MS), now)).toBe(true);
  });
});
