// Ignore a person (approved 9 Dec, board "Ignore a person"): the approved words, and the few
// seconds Undo stays. Pure.

/** How long "<name> is ignored. Undo" stays in the row's place (design.md §5: a few seconds). */
export const UNDO_IGNORE_MS = 6_000;

/** The undo line in the row's place, without its button. */
export function ignoredLine(name: string): string {
  return `${name} is ignored.`;
}

/**
 * The quiet line at the top of an ignored person's conversation, without Stop ignoring. A name
 * that ends in a full stop ("Maya R.") isn't given a second one.
 */
export function ignoringLine(name: string): string {
  return `You're ignoring ${name}${name.endsWith(".") ? "" : "."} Waggle doesn't answer them.`;
}

/** Settings › Ignored people: "Instagram · since 9 Dec" (the viewer's day). */
export function ignoredSinceLine(platform: string, ignoredAt: string, timeZone = "UTC"): string {
  const day = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone,
  }).format(new Date(ignoredAt));
  return `${platform} · since ${day}`;
}

/** Up to two initials for the avatar ("Maya R." → "MR", "@jun.tan" → "JT"). */
export function initialsOf(name: string): string {
  const letters = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase());
  return letters.join("") || "?";
}
