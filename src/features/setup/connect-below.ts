// Connect screen, tidier: option A (board "Connect screen, tidier", approved 16 Dec). Under the
// platform rows, three layers: connect (Show more places, the "connect them after setup" note
// inside it), then the green trust box, then the other ways (See your day with Waggle, one "Need help
// connecting?" row opening a sheet with How to switch and Having trouble), then Joining.

/** The quiet card (the › is drawn beside it): Your day with Waggle, its words approved 17 Dec. */
export const TRY_FIRST_CARD = "Not ready to connect? See your day with Waggle";
export const TRY_FIRST_HREF = "/connect/try";
/** The one help row under the trust box, and its sheet's title. */
export const NEED_HELP = "Need help connecting?";

export type BelowItem = "trust" | "try-first" | "help";
export type HelpSection = "switch" | "trouble";

/**
 * Pure: what sits under the platform rows, in order. The trust box always; the try-first card
 * under the same rule as before (no account connected yet); the help row only when the rows
 * show (not with Free full or the personal-Instagram box, which carries its own steps).
 */
export function belowTiles({
  tilesShown,
  tryFirst,
}: {
  tilesShown: boolean;
  tryFirst: boolean;
}): BelowItem[] {
  return [
    "trust",
    ...(tryFirst ? (["try-first"] as const) : []),
    ...(tilesShown ? (["help"] as const) : []),
  ];
}

/** Pure: the help sheet's rows. How to switch only while a switchable platform is still to connect. */
export function helpSections(switchPlatforms: readonly string[]): HelpSection[] {
  return switchPlatforms.length > 0 ? ["switch", "trouble"] : ["trouble"];
}

/**
 * Pure: where the "Google Business, WhatsApp, Pinterest and more" note shows. Inside the opened
 * "Show more places" list (at its end); with no such link (nothing more to show), under the rows
 * as before.
 */
export function laterNoteShows({
  later,
  hasMore,
  all,
}: {
  later: number;
  hasMore: boolean;
  all: boolean;
}): boolean {
  return later > 0 && (all || !hasMore);
}
