import { describe, expect, it } from "vitest";
import { searchedAlready } from "./listing-searched";

// Review fix 7 (15 Dec): Try it first's "Read my website" needs a listing row before connect, but
// that row must not stop the Google search at first connect. A row counts as searched only when a
// search ran (or the owner answered, or the connect lookup claimed it).
const row = (over: Partial<Parameters<typeof searchedAlready>[0]> = {}) => ({
  catch_up_id: null,
  text_searches: 0,
  answered_at: null,
  ...over,
});

describe("searchedAlready", () => {
  it("a website-only row from Try it first is not searched yet", () => {
    expect(searchedAlready(row())).toBe(false);
  });
  it("a Google search in Try it first counts", () => {
    expect(searchedAlready(row({ text_searches: 1 }))).toBe(true);
  });
  it("an answer counts (Not you?, Yes)", () => {
    expect(searchedAlready(row({ answered_at: "2026-12-15T10:00:00Z" }))).toBe(true);
  });
  it("a row the connect lookup claimed counts", () => {
    expect(searchedAlready(row({ catch_up_id: "c1" }))).toBe(true);
  });
});
