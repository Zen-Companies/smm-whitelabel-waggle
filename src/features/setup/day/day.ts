// Your day with Waggle (board RDayWithWaggle, approved 17 Dec): the rules and the words, pure and
// client-safe. Every on-screen word is the board's unless marked "not on the board".

import { openDaysFromText } from "../chat-hours";
import type { DayPlan } from "./writer";

// --- Limits ------------------------------------------------------------------------------------

/** Things per business. Photos count one by one ("the 6 things you showed it"). */
export const THINGS_MAX = 10;
export const FILE_MAX_BYTES = 10 * 1024 * 1024;
/** Per login, in 24 hours: things read and days written (each is AI spend). */
export const READS_PER_DAY = 30;
export const DAYS_PER_DAY = 10;
/** "Email me my day", per login. */
export const EMAILS_PER_HOUR = 3;
/** The screen stops waiting here and shows what's ready. */
export const DAY_WAIT_MS = 45_000;
/** A read or a line still going after this was stopped half-way. */
export const STUCK_MS = 2 * 60_000;
/** A line is tried twice, then left out: a shorter day, never a broken one. */
export const LINE_TRIES = 2;

export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const PDF_TYPE = "application/pdf";
export const WORDS_MAX = 600;
export const ANSWER_MAX = 300;

export type ThingKind = "link" | "words" | "photos" | "file";
export type ThingState = "uploading" | "reading" | "read" | "failed";

/** Pure: what's wrong with the files picked, or null. */
export function filesProblem(
  kind: "photos" | "file",
  files: readonly { type: string; size: number }[],
  itemsNow: number,
): "type" | "size" | "full" | null {
  if (!files.length) return "type";
  const ok = (t: string) =>
    kind === "file" ? t === PDF_TYPE : (PHOTO_TYPES as readonly string[]).includes(t);
  if (files.some((f) => !ok(f.type))) return "type";
  if (files.some((f) => f.size <= 0 || f.size > FILE_MAX_BYTES)) return "size";
  return itemsNow + files.length > THINGS_MAX ? "full" : null;
}

// --- Words on screen ------------------------------------------------------------------------------

export const WORDS = {
  showTitle: "Show Waggle your business",
  showSub: "Add one thing or a few. Then watch a day of Waggle working for you.",
  firstField: "Paste a link, or tell me what you do",
  moreField: "Add a link, or tell me more",
  moreFieldWide: "Add a link, tell me more, or drop files here",
  add: "Add",
  orAdd: "or add",
  photos: "Photos",
  photosSub: "Price list, menu, or your work",
  file: "A file",
  shown: "What you've shown Waggle",
  keep: "Files are read, then deleted. Photos of your work are kept for your posts.",
  go: "Show me my day",
  read: "Read",
  gotIt: "Got it",
  reading: "Reading…",
  writingPost: "Writing your next post…",
  tapToFix: "Something wrong? Tap it.",
  restFine: "The rest is fine.",
  tryFile: "Try another file",
  whichPrice: "Which price is right?",
  preview: "PREVIEW",
  made: "Made from what you showed me. Nothing was sent to anyone.",
  askFirst: "Ask me first",
  onItsOwn: "Reply on its own",
  plan: "This comes with a plan. On Free, you approve every reply.",
  send: "Send",
  sent: "You tapped Send",
  answered: "Waggle answered",
  answeredNight: "Waggle answered while you slept",
  readyNight: "Written and ready when you wake up",
  privateToo: "Plus a private message, on Facebook and Instagram",
  looksGood: "Looks good",
  changeIt: "Change it",
  wontGuess: "Waggle won't guess this one.",
  tell: "Tell Waggle",
  knows: "Waggle knows this now",
  told: "You told Waggle",
  stillWriting: "Still writing the rest of your day…",
  real: "Make this real",
  fromShown: "From what you showed Waggle",
  replyAs: "Reply as your customer",
  backToDay: "← Back to your day",
  placesTitle: "Put Waggle on your real messages",
  places: "Where do customers message you most?",
  trust: "Nothing is ever sent without your OK.",
  saved: "What you showed Waggle is saved.",
  email: "Email me my day",
  postReady: "Your post is ready",
  seePost: "See my post",
} as const;

/** Not on the board: the states it has no words for (listed for the owner, 17 Dec). */
export const EXTRA_WORDS = {
  fileSub: "PDF",
  thin: "Tell me a bit more: what you sell, a price, or when you're open.",
  failed: "Couldn't do that. Please try again.",
  badLink: "Waggle can't open that address. Check it and try again.",
  full: "That's 10 things, the most for now. Remove one to add another.",
  readLimit: "That's a lot for one day. Try again tomorrow.",
  badPhoto: "Use JPG, PNG or WebP photos, up to 10 MB each.",
  badFile: "Use a PDF, up to 10 MB.",
  unread: "Couldn't read it",
  tryLink: "Try another link",
  tryPhoto: "Try another photo",
  whichHours: "Which hours are right?",
  approved: "You tapped Looks good",
  save: "Save",
  cancel: "Cancel",
  back: "← Back",
  emailed: (to: string) => `We sent it to ${to}.`,
  emailLimit: "That's enough emails for now. Try again in an hour.",
} as const;

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** "Your Saturday with Waggle". */
export const dayTitle = (weekday: number) => `Your ${WEEKDAYS[weekday] ?? "day"} with Waggle`;
/** "Getting to know Sweet Bee Cakes" ("your business" until something says its name). */
export const knowTitle = (name: string | null) => `Getting to know ${name || "your business"}`;
export const photosLabel = (n: number) => (n === 1 ? "1 photo" : `${n} photos`);
export const rememberLine = (n: number) =>
  `Waggle also remembers the ${n === 1 ? "thing" : `${n} things`} you showed it`;
/** A thing's name in the list: the owner's words in quotes. */
export const thingName = (t: { kind: ThingKind; label: string }) =>
  t.kind === "words" ? `“${t.label}”` : t.label;

// --- What Waggle found --------------------------------------------------------------------------

export interface FoundWords {
  name?: string | null;
  place?: string | null;
  /** How the business writes, as the screen says it: "warm and short". */
  tone?: string | null;
  /** The same for the writer: style notes, never facts, and the language they write in. */
  style?: string | null;
  language?: string | null;
  /** What its prices are for: "cakes". */
  priced?: string | null;
}

export interface FactRow {
  id: string;
  title: string;
  content: string;
  kind: string | null;
  thingId: string | null;
}

export interface ThingFacts {
  id: string;
  kind: ThingKind;
  label: string;
  found: FoundWords;
}

export interface Finding {
  /** What fixing it changes: a fact's id, or the name or the way they talk. */
  ref: string;
  strong: string;
  rest: string;
  /** What the owner edits. */
  value: string;
}

/** One price per line, "Birthday cake: $45". */
export const priceLine = (item: string, price: string) => `${item}: ${price}`;
export function priceLines(content: string): { item: string; price: string; line: string }[] {
  return content.split("\n").flatMap((line) => {
    const i = line.lastIndexOf(": ");
    const item = line.slice(0, i).trim();
    const price = line.slice(i + 2).trim();
    return i > 0 && item && price ? [{ item, price, line }] : [];
  });
}

const first = (things: readonly ThingFacts[], key: keyof FoundWords) =>
  things.map((t) => t.found[key]?.trim()).find(Boolean) ?? null;

export const businessNameOf = (things: readonly ThingFacts[]) => first(things, "name");

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Pure: only real findings, the name first and how they talk last. */
export function findingsOf(things: readonly ThingFacts[], facts: readonly FactRow[]): Finding[] {
  const out: Finding[] = [];
  const name = first(things, "name");
  const place = first(things, "place");
  if (name) out.push({ ref: "name", strong: name, rest: place ? ` in ${place}` : "", value: name });
  for (const f of facts) {
    const value = f.content;
    const lines = f.kind === "price" ? priceLines(f.content) : [];
    if (lines.length > 1) {
      const priced = things.find((t) => t.id === f.thingId)?.found.priced?.trim();
      out.push({
        ref: f.id,
        strong: `${lines.length} ${priced || "prices"}`,
        rest: priced ? " with prices" : "",
        value,
      });
      continue;
    }
    const flat = f.content.replace(/\s+/g, " ").trim();
    const short = flat.length <= 60 && !f.title.endsWith("?");
    out.push({
      ref: f.id,
      strong: short ? flat : f.title,
      rest: short ? "" : ` ${clip(flat, 90)}`,
      value,
    });
  }
  const tone = first(things, "tone");
  if (tone) out.push({ ref: "tone", strong: "How you talk:", rest: ` ${tone}`, value: tone });
  return out;
}

// --- Two things disagree ---------------------------------------------------------------------------

export interface Conflict {
  /** price:<item> or hours. */
  key: string;
  kind: "price" | "hours";
  /** "For a birthday cake". */
  about: string | null;
  options: { factId: string; label: string }[];
}

const wordsKey = (s: string) =>
  (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((w) => !["a", "an", "the", "our", "from", "each", "per"].includes(w))
    .map((w) => (w.length > 3 ? w.replace(/(?<!s)s$/, "") : w))
    .join(" ");
const amounts = (s: string) =>
  (s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, ""))).join("/");

const forItem = (item: string) => {
  const s = item.toLowerCase();
  return `For ${/s$/.test(s) ? "" : /^[aeiou]/.test(s) ? "an " : "a "}${s}`;
};

/** "from your price list", "from your website"; two of the same kind are told apart by name. */
function sourceWords(things: readonly ThingFacts[], ids: readonly (string | null)[]): string[] {
  const of = ids.map((id) => things.find((t) => t.id === id));
  const words = of.map((t) =>
    t?.kind === "link"
      ? "your website"
      : t?.kind === "words"
        ? "what you told me"
        : "your price list",
  );
  return words.map((w, i) =>
    words.filter((x) => x === w).length > 1 && of[i] ? thingName(of[i]) : w,
  );
}

/**
 * Pure: where two different things give a different price for the same item, or different hours.
 * Waggle asks once and never picks. An item with several prices in one thing (sizes) isn't a
 * disagreement by itself, nor are hours that can't be read as hours.
 */
export function conflictsOf(things: readonly ThingFacts[], facts: readonly FactRow[]): Conflict[] {
  const out: Conflict[] = [];
  const option = (f: FactRow, text: string) => ({ f, text });
  const add = (c: Omit<Conflict, "options">, picks: { f: FactRow; text: string }[]) => {
    const from = sourceWords(
      things,
      picks.map((p) => p.f.thingId),
    );
    out.push({
      ...c,
      options: picks.map((p, i) => ({ factId: p.f.id, label: `${p.text}, from ${from[i]}` })),
    });
  };
  const mine = facts.filter((f) => f.thingId);

  const items = new Map<string, { item: string; f: FactRow; price: string }[]>();
  for (const f of mine.filter((x) => x.kind === "price")) {
    const seen = new Map<string, { item: string; f: FactRow; price: string }[]>();
    for (const l of priceLines(f.content)) {
      const key = wordsKey(l.item);
      if (key) seen.set(key, [...(seen.get(key) ?? []), { item: l.item, f, price: l.price }]);
    }
    for (const [key, all] of seen) {
      if (all.length === 1) items.set(key, [...(items.get(key) ?? []), all[0]!]);
    }
  }
  for (const [key, all] of items) {
    const different = all.filter(
      (x, i) =>
        amounts(x.price) && all.findIndex((y) => amounts(y.price) === amounts(x.price)) === i,
    );
    if (different.length > 1) {
      add(
        { key: `price:${key}`, kind: "price", about: forItem(all[0]!.item) },
        different.map((d) => option(d.f, d.price)),
      );
    }
  }

  const hours = mine
    .filter((f) => f.kind === "hours")
    .map((f) => ({ f, days: JSON.stringify(openDaysFromText(f.content)) }))
    .filter((h) => h.days !== "[]");
  const differentHours = hours.filter((h, i) => hours.findIndex((o) => o.days === h.days) === i);
  if (differentHours.length > 1) {
    add(
      { key: "hours", kind: "hours", about: null },
      differentHours.map((h) => option(h.f, h.f.content.replace(/\s+/g, " ").trim())),
    );
  }
  return out;
}

/**
 * Pure: what changes once the owner says which one is right: the others lose that price (or their
 * hours). Null content: nothing is left of that fact, so it goes.
 */
export function settleConflict(
  conflict: Conflict,
  chosenId: string,
  facts: readonly FactRow[],
): { id: string; content: string | null }[] {
  const chosen = facts.find((f) => f.id === chosenId);
  if (!chosen) return [];
  if (conflict.kind === "hours") {
    const keep = JSON.stringify(openDaysFromText(chosen.content));
    return facts
      .filter(
        (f) =>
          f.thingId &&
          f.kind === "hours" &&
          f.id !== chosenId &&
          JSON.stringify(openDaysFromText(f.content)) !== keep,
      )
      .map((f) => ({ id: f.id, content: null }));
  }
  const key = conflict.key.slice("price:".length);
  const priceIn = (f: FactRow) => priceLines(f.content).filter((l) => wordsKey(l.item) === key);
  const keep = amounts(priceIn(chosen)[0]?.price ?? "");
  return facts
    .filter((f) => f.thingId && f.kind === "price" && f.id !== chosenId)
    .flatMap((f) => {
      const wrong = priceIn(f).filter((l) => amounts(l.price) !== keep);
      if (!wrong.length) return [];
      const left = f.content.split("\n").filter((l) => !wrong.some((w) => w.line === l));
      return [{ id: f.id, content: left.join("\n").trim() || null }];
    });
}

// --- The day ------------------------------------------------------------------------------------------

export const SLOTS = ["morning", "midday", "afternoon", "evening", "night"] as const;
export type Slot = (typeof SLOTS)[number];
export type Channel = "message" | "comment" | "post";

export const SLOT_TIME: Record<Slot, string> = {
  morning: "7:42 AM",
  midday: "12:10 PM",
  afternoon: "3:00 PM",
  evening: "6:20 PM",
  night: "11:48 PM",
};

export interface NewLine {
  slot: Slot;
  channel: Channel;
  question: string;
  needsOwner: boolean;
}

/**
 * Pure: the plan as at most 5 lines, one per time of day: the comment at midday, messages in the
 * morning and at night (then wherever there's room), the post in the afternoon, and the owner's
 * one in the evening. Fewer questions: a shorter day.
 */
export function linesOf(plan: DayPlan): NewLine[] {
  const at = new Map<Slot, NewLine>();
  const put = (slot: Slot, channel: Channel, question: string, needsOwner = false) =>
    at.set(slot, { slot, channel, question: question.slice(0, 600), needsOwner });
  const comment = plan.questions.find((q) => q.channel === "comment");
  if (comment) put("midday", "comment", comment.text);
  const messages = plan.questions.filter((q) => q.channel === "message");
  const late = messages.filter((q) => {
    if (q.at === "midday" || at.has(q.at)) return true;
    put(q.at, "message", q.text);
    return false;
  });
  for (const q of late) {
    const free = (["morning", "night", "midday"] as const).find((s) => !at.has(s));
    if (free) put(free, "message", q.text);
  }
  if (plan.postIdea) put("afternoon", "post", plan.postIdea);
  if (plan.needsYou) put("evening", "message", plan.needsYou, true);
  return SLOTS.flatMap((s) => at.get(s) ?? []);
}

export interface LineView {
  id: string;
  slot: Slot;
  channel: Channel;
  question: string;
  reply: string | null;
  state: "waiting" | "writing" | "ready" | "failed";
  /** The facts don't answer it. */
  needsOwner: boolean;
  /** Answered, but the engine wants the owner to look first: never answered "on its own". */
  checkFirst: boolean;
  /** What the owner told Waggle for it, once they did. */
  told: string | null;
  sent: boolean;
  approved: boolean;
  /** The post's photo (a link that works for an hour). */
  photo: string | null;
}

/** "Message from Ana", "Comment on your photo", "Your next post", "Needs you"… */
export function lineHeading(
  line: Pick<LineView, "slot" | "channel" | "needsOwner">,
  hasPhoto: boolean,
): string {
  if (line.channel === "post") return "Your next post";
  if (line.needsOwner) return "Needs you";
  if (line.channel === "comment")
    return hasPhoto ? "Comment on your photo" : "Comment on your post";
  if (line.slot === "night") return "Message, while you slept";
  return line.slot === "morning" ? "Message from Ana" : "Message";
}

/**
 * Pure: the line as it shows when Waggle would reply on its own (4c): one the engine wants the owner
 * to check isn't answered, it needs them.
 */
export const onItsOwnLine = (l: LineView): LineView =>
  l.checkFirst ? { ...l, needsOwner: true, reply: null } : l;

/** Pure: the symbols of money in a text that none of its sources has (rule 8). */
export function addedCurrency(text: string, sources: readonly string[]): boolean {
  const all = sources.join(" ");
  return (text.match(/\p{Sc}/gu) ?? []).some((c) => !all.includes(c));
}

// --- What the screen gets -------------------------------------------------------------------------------

export interface ThingView {
  id: string;
  kind: ThingKind;
  label: string;
  state: ThingState;
  items: number;
  /** Its photos still kept (links that work for an hour). */
  thumbs: string[];
}

export interface DaySnapshot {
  things: ThingView[];
  findings: Finding[];
  conflicts: Conflict[];
  name: string | null;
  day: { weekday: number; stale: boolean; lines: LineView[] } | null;
}

export const EMPTY_SNAPSHOT: DaySnapshot = {
  things: [],
  findings: [],
  conflicts: [],
  name: null,
  day: null,
};

export const isBusy = (t: { state: ThingState }) =>
  t.state === "uploading" || t.state === "reading";
export const itemsOf = (things: readonly { items: number }[]) =>
  things.reduce((n, t) => n + t.items, 0);
export const isWriting = (l: { state: LineView["state"] }) =>
  l.state === "waiting" || l.state === "writing";

/** Pure: the lines that show: everything but the ones that couldn't be written. */
export const shownLines = (lines: readonly LineView[]) => lines.filter((l) => l.state !== "failed");
