import { kindForType } from "../ai-flow";
import type { FoundWords, ThingFacts, ThingView } from "./day";

// "Show Waggle your business": the little place that becomes theirs (boards RDayShop and
// RDayPlaces, approved 17 Dec). Nothing read yet: a quiet street. Then the place that fits the
// business, with its name, up to 3 of its photos, a price board and a note. Waggle picks it from
// what it read and never asks; when it isn't sure, it's a shop. Pure.

/** Setup's kinds of business (starter.ts), plus one that works online or from a desk. */
export const READ_KINDS = [
  "food",
  "shop",
  "beauty",
  "health",
  "fitness",
  "services",
  "realestate",
  "online",
] as const;
export type ReadKind = (typeof READ_KINDS)[number];

export type Place = "shop" | "salon" | "clinic" | "gym" | "van" | "house" | "desk";
const PLACE: Record<ReadKind, Place> = {
  food: "shop",
  shop: "shop",
  beauty: "salon",
  health: "clinic",
  fitness: "gym",
  services: "van",
  realestate: "house",
  online: "desk",
};

export const readKindOf = (v: unknown): ReadKind | null => READ_KINDS.find((k) => k === v) ?? null;
export const placeOf = (kind: string | null | undefined): Place =>
  PLACE[readKindOf(kind) ?? "shop"];

/** People who work online or at a desk: setup's own list calls most of them local services. */
const DESK =
  /photograph|videograph|\bcoach|consult|\bagency|freelanc|designer|developer|\btutor|account(?:ant|ing)|book-?keep|lawyer|attorney|copywrit|virtual assistant|online (?:shop|store|business|course)|e-?commerce|dropship|influencer|content creator/i;

/** Pure: the kind in what somebody calls a business ("mobile dog groomer"), or null. */
export function kindFromWords(words: string): ReadKind | null {
  if (DESK.test(words)) return "online";
  return readKindOf(kindForType(words).kind);
}

/** The first thing that says it wins, like the name. */
export const businessKindOf = (things: readonly ThingFacts[]): ReadKind | null =>
  things.map((t) => readKindOf(t.found.kind satisfies FoundWords["kind"])).find(Boolean) ?? null;

/** What a thing changes in the picture. */
export type Part = "sign" | "photos" | "board" | "note";
const partOf = (t: ThingView): Part =>
  t.kind === "link"
    ? "sign"
    : t.kind === "file"
      ? "board"
      : t.kind === "photos"
        ? t.thumbs.length
          ? "photos"
          : "board" // A photo of a price list is read, not kept.
        : "note";

export interface Scene {
  place: Place;
  name: string | null;
  photos: string[];
  board: boolean;
  note: boolean;
  /** Where the bee is: at the last thing read, come from the one before it. */
  at: Part;
  from: Part | null;
}

export const PHOTOS_SHOWN = 3;

/** Pure: the picture of what's been read so far; null while nothing has (the quiet street). */
export function sceneOf(
  things: readonly ThingView[],
  business: { name: string | null; kind: string | null },
): Scene | null {
  const read = things.filter((t) => t.state === "read");
  if (!read.length) return null;
  const parts = read.map(partOf);
  const at = parts.at(-1)!;
  return {
    place: placeOf(business.kind),
    name: business.name,
    photos: read.flatMap((t) => t.thumbs).slice(0, PHOTOS_SHOWN),
    board: parts.includes("board"),
    note: parts.includes("note"),
    at,
    from: parts.findLast((p) => p !== at) ?? null,
  };
}

/** A letter's width next to its height, about, in Outfit 600. */
const LETTER = 0.56;
const SMALLEST = 13;

/**
 * Pure: a name on a sign `width` wide and `height` high: as big as it fits (up to `size`), smaller
 * when it's long, then on two lines, and cut with … only after that.
 */
export function signLines(
  name: string,
  box: { width: number; height: number; size: number },
): { lines: string[]; size: number } {
  const text = name.replace(/\s+/g, " ").trim();
  const fit = (s: string) => Math.floor(box.width / (Math.max(1, [...s].length) * LETTER));
  const one = Math.min(box.size, fit(text));
  if (one >= 16 || !text.includes(" ")) {
    if (one >= SMALLEST) return { lines: [text], size: one };
    return { lines: [cut(text, box.width)], size: SMALLEST };
  }
  const words = text.split(" ");
  const halves = words
    .slice(1)
    .map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")]);
  const longest = (h: string[]) => Math.max(...h.map((s) => [...s].length));
  const best = halves.reduce((a, b) => (longest(b) < longest(a) ? b : a));
  const two = Math.min(Math.floor(box.height / 2.4), ...best.map(fit));
  return two >= SMALLEST
    ? { lines: best, size: two }
    : { lines: best.map((s) => cut(s, box.width)), size: SMALLEST };
}

function cut(s: string, width: number): string {
  const most = Math.floor(width / (SMALLEST * LETTER));
  const letters = [...s];
  return letters.length > most
    ? `${letters
        .slice(0, most - 1)
        .join("")
        .trimEnd()}…`
    : s;
}
