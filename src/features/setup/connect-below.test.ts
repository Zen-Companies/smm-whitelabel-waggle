import { describe, expect, it } from "vitest";
import {
  belowTiles,
  helpSections,
  laterNoteShows,
  NEED_HELP,
  TRY_FIRST_CARD,
  TRY_FIRST_HREF,
} from "./connect-below";
import { showsTryFirst } from "./try-first";

// Connect screen, tidier: option A (approved 16 Dec).
describe("belowTiles", () => {
  it("trust, then try first, then the help row", () => {
    expect(belowTiles({ tilesShown: true, tryFirst: true })).toEqual([
      "trust",
      "try-first",
      "help",
    ]);
  });
  it("the try-first card only when it showed before (no account connected yet)", () => {
    expect(belowTiles({ tilesShown: true, tryFirst: showsTryFirst([]) })).toContain("try-first");
    expect(belowTiles({ tilesShown: true, tryFirst: showsTryFirst(["instagram"]) })).toEqual([
      "trust",
      "help",
    ]);
  });
  it("no help row when the rows don't show (Free full, personal Instagram)", () => {
    expect(belowTiles({ tilesShown: false, tryFirst: true })).toEqual(["trust", "try-first"]);
  });
});

describe("helpSections", () => {
  it("the sheet holds both: How to switch and Having trouble", () => {
    expect(helpSections(["instagram", "facebook", "tiktok"])).toEqual(["switch", "trouble"]);
  });
  it("only the tips once nothing switchable is left to connect", () => {
    expect(helpSections([])).toEqual(["trouble"]);
  });
});

describe("laterNoteShows", () => {
  it("inside Show more places: hidden until it's opened", () => {
    expect(laterNoteShows({ later: 3, hasMore: true, all: false })).toBe(false);
    expect(laterNoteShows({ later: 3, hasMore: true, all: true })).toBe(true);
  });
  it("under the rows when there's no Show more places", () => {
    expect(laterNoteShows({ later: 3, hasMore: false, all: false })).toBe(true);
  });
  it("never with nothing to connect later", () => {
    expect(laterNoteShows({ later: 0, hasMore: true, all: true })).toBe(false);
  });
});

describe("words", () => {
  it("the two new lines, and the try-first card goes to /connect/try", () => {
    expect(TRY_FIRST_CARD).toBe("Not ready to connect? See your day with Waggle");
    expect(NEED_HELP).toBe("Need help connecting?");
    expect(TRY_FIRST_HREF).toBe("/connect/try");
  });
});
