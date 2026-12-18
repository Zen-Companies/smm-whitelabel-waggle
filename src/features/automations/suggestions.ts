import { z } from "zod";
import type { CommentAutomationInput } from "@/lib/social/types";
import { canDm, placeholders } from "./comment-dm";

// Automations round 2 (board "Automations, round 2: one answer vs per post", approved 9 Dec):
// after the 30-day read, "Waggle can do these on its own". Only questions with one true answer for
// everyone become an account-wide automation (the menu link, thanks for a story mention, and a
// giveaway for a quiet account). Price-type questions depend on the post, so they stay with
// Waggle's replies (which read the post) and only get a ✓ line. No AI: the messages are templates
// filled with the owner's own answers. Pure, tested.

// Round 3 (board lane "ROUND 3 · BY BUSINESS TYPE", approved 9 Dec): the "one answer for
// everyone" row follows the business type the app already knows (step 1, or the Page/Instagram
// category); nothing new is asked. Food keeps MENU; beauty, health and fitness get BOOK; a shop
// SHOP; real estate VIEW; services QUOTE; anything else (or unknown) INFO. Each is shown only when
// people asked for it in the read AND the owner's own checked Business info has the link (food:
// or a short menu answer). Story thanks only for the types that tend to get tagged.

/** The one-answer kinds, one per business type. */
export const ONE_ANSWER_KINDS = ["menu", "book", "shop", "view", "quote", "info"] as const;
export type OneAnswerKind = (typeof ONE_ANSWER_KINDS)[number];

export const SUGGESTION_KINDS = [...ONE_ANSWER_KINDS, "story_thanks", "giveaway"] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];

/** At most this many rows on the screen (the ✓ prices line counts as one). */
export const SUGGESTIONS_MAX = 3;
/** Fewer messages than this in 30 days: a quiet account (the giveaway is suggested). */
export const QUIET_MESSAGES = 5;
/** A menu answer longer than this isn't pasted into a DM (only a link is). */
export const MENU_ANSWER_MAX = 300;

/** The business types the setup feature knows (its BUSINESS_KINDS keys). */
export type BusinessType =
  "food" | "beauty" | "shop" | "realestate" | "fitness" | "services" | "health" | "other";

const TYPE_ANSWER: Record<BusinessType, OneAnswerKind> = {
  food: "menu",
  beauty: "book",
  health: "book",
  fitness: "book",
  shop: "shop",
  realestate: "view",
  services: "quote",
  other: "info",
};

/** The one-answer kind for a business type; unknown types are "other" (INFO). */
export const oneAnswerKind = (type: string | null | undefined): OneAnswerKind =>
  TYPE_ANSWER[(type ?? "other") as BusinessType] ?? "info";

/** Types whose customers tend to tag them in stories (decision 2, 9 Dec). */
const TAGGED_TYPES: ReadonlySet<string> = new Set(["food", "beauty", "fitness", "shop"]);

/** "Can I see your menu?", "menu po", "carta"… (any language the owners see most). */
const MENU = /\b(menu|menus|men[uú]|carta|price ?list|pricelist)\b/i;

interface OneAnswer {
  /** The comment word (and the keyword Zernio listens for). */
  word: string;
  title: string;
  why: string;
  /** The automation's name in Zernio. */
  name: string;
  /** What people write when they ask for it (the read's messages). */
  asks: RegExp;
  /** What the owner's Business info entry is about (its title or content). */
  topic: RegExp;
  /** The DM, from the owner's link (or, for the menu, a short answer). */
  message: (what: string) => string;
}

const ONE_ANSWER: Record<OneAnswerKind, OneAnswer> = {
  menu: {
    word: "MENU",
    title: "Send the menu to anyone who comments MENU",
    why: "asked for your menu",
    name: "Send the menu: comment MENU",
    asks: MENU,
    topic: MENU,
    message: (what) => `Here's our menu, {first name}: ${what}`,
  },
  book: {
    word: "BOOK",
    title: "Send your booking link to anyone who comments BOOK",
    why: "asked to book",
    name: "Send the booking link: comment BOOK",
    asks: /\b(book|booking|bookings|appointments?|available|availability|schedules?|slots?)\b/i,
    topic: /\b(book|booking|bookings|appointments?)\b/i,
    message: (link) => `Here's where to book, {first name}: ${link}`,
  },
  shop: {
    word: "SHOP",
    title: "Send your shop link to anyone who comments SHOP",
    why: "asked where to buy",
    name: "Send the shop link: comment SHOP",
    asks: /\b(where (?:to|can i) buy|order|orders|ordering|link|shipping|delivery|shop)\b/i,
    topic: /\b(shop|store|order|orders|ordering)\b/i,
    message: (link) => `Here's our shop, {first name}: ${link}`,
  },
  view: {
    word: "VIEW",
    title: "Send your listings to anyone who comments VIEW",
    why: "asked about listings",
    name: "Send the listings: comment VIEW",
    asks: /\b(available|availability|viewings?|units?|listings?)\b/i,
    topic: /\b(listings?|viewings?)\b/i,
    message: (link) => `Here are our listings, {first name}: ${link}`,
  },
  quote: {
    word: "QUOTE",
    title: "Reply to anyone who comments QUOTE",
    why: "asked for a quote",
    name: "Reply to quotes: comment QUOTE",
    asks: /\b(quote|quotes|quotation|estimate|estimates|how much to fix|do you cover|rates)\b/i,
    topic: /\b(quote|quotes|quotation|book|booking|contact)\b/i,
    message: (link) =>
      `Thanks {first name}! Tell us what you need and your area, or book a call here: ${link}`,
  },
  info: {
    word: "INFO",
    title: "Send your website to anyone who comments INFO",
    why: "asked for more info",
    name: "Send the website: comment INFO",
    asks: /\b(info|link|website|details)\b/i,
    topic: /\b(website|site|web|link)\b/i,
    message: (link) => `Here you go, {first name}: ${link}`,
  },
};

export interface AutomationSuggestion {
  kind: SuggestionKind;
  /** "4 people asked for your menu"; null when the read can't tell (story mentions). */
  why: string | null;
  title: string;
  /** The DM, with "{first name}" as the owner writes it. */
  message: string;
  /** "One answer for everyone · on all your posts", "Instagram", "On your next post". */
  where: string;
  /** Starts switched on (decision 1, 9 Dec); the giveaway starts off. */
  on: boolean;
}

export interface SuggestionsScreen {
  suggestions: AutomationSuggestion[];
  /** "6 people asked about prices, on 3 different posts"; null when none did. */
  price: { why: string } | null;
}

/** The owner's answer for the type's one-answer row: a link, or (menu only) a short answer. */
/** `from`: the Business info answer it came from (its title), shown as "From your answer …". */
export type OwnerAnswer = { link: string | null; answer: string | null; from?: string } | null;

/** What the read found, counted by the setup feature from the pulled messages. */
export interface ReadSignals {
  /** The read account's platform. */
  platform: string;
  /** The business type (setup's kind key); null or unknown: "other". */
  businessType: string | null;
  /** Comments and DMs found in the last 30 days. */
  messages: number;
  /** People who asked for the type's one answer (the menu, to book, a quote…). */
  asks: number;
  /** People who asked about prices in a comment, and on how many different posts. */
  priceAsks: number;
  pricePosts: number;
  /** Story mentions seen; null: the read can't tell (Waggle doesn't read story mentions). */
  storyMentions: number | null;
  /** The owner's answer for the type's one-answer row, from the business info. */
  answer: OwnerAnswer;
  businessName: string | null;
}

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/** The DM for each kind, from the owner's own words (no AI, nothing invented). */
export function suggestionMessage(
  kind: SuggestionKind,
  input: { answer?: OwnerAnswer; businessName?: string | null },
): string | null {
  if (kind === "story_thanks") {
    const name = input.businessName?.trim();
    return `Thank you for the shout-out, {first name}! 💛${name ? ` See you at ${name}.` : ""}`;
  }
  if (kind === "giveaway") return "You're in, {first name}! Winner picked Friday 🎉";
  // Only the menu may be a short answer; every other kind needs the owner's link.
  const what = input.answer?.link ?? (kind === "menu" ? input.answer?.answer : null) ?? null;
  return what ? ONE_ANSWER[kind].message(what) : null;
}

/**
 * The screen's rows, or null when nothing fits (the screen is skipped). Story mentions are
 * Instagram only (Zernio), and only for types that tend to get tagged; when the read can't tell
 * whether anyone mentioned the account, it's still suggested, without a count.
 */
export function suggestAutomations(s: ReadSignals): SuggestionsScreen | null {
  const rows: AutomationSuggestion[] = [];
  const dm = canDm(s.platform);
  const kind = oneAnswerKind(s.businessType);
  const one = ONE_ANSWER[kind];
  const message = suggestionMessage(kind, { answer: s.answer });
  if (dm && s.asks > 0 && message) {
    rows.push({
      kind,
      why: `${people(s.asks)} ${one.why}`,
      title: one.title,
      message,
      where: oneAnswerWhere(s.answer?.from),
      on: true,
    });
  }
  if (
    s.platform === "instagram" &&
    s.storyMentions !== 0 &&
    TAGGED_TYPES.has(s.businessType ?? "other")
  ) {
    rows.push({
      kind: "story_thanks",
      why: s.storyMentions ? `${people(s.storyMentions)} tagged you in their story` : null,
      title: "Thank people who mention you in a story",
      message: suggestionMessage("story_thanks", { businessName: s.businessName })!,
      where: "Instagram",
      on: true,
    });
  }
  if (dm && s.messages < QUIET_MESSAGES) {
    rows.push({
      kind: "giveaway",
      why: "Get comments going",
      title: "Comment WIN to enter",
      message: suggestionMessage("giveaway", {})!,
      where: "On your next post",
      on: false,
    });
  }
  const shown = rows.slice(0, SUGGESTIONS_MAX);
  const price =
    s.priceAsks > 0 && shown.length < SUGGESTIONS_MAX
      ? {
          why: `${people(s.priceAsks)} asked about prices${s.pricePosts > 1 ? `, on ${s.pricePosts} different posts` : ""}`,
        }
      : null;
  if (!shown.length && !price) return null;
  return { suggestions: shown, price };
}

export const asksForMenu = (text: string): boolean => MENU.test(text);

/**
 * Whether a message asks for the type's one answer. "price list" is a menu ask only for food
 * (decision 3); for other types it isn't one (a comment with it still counts toward the prices
 * line, through the price topic).
 */
export const asksFor = (kind: OneAnswerKind, text: string): boolean =>
  ONE_ANSWER[kind].asks.test(text);

const URL_IN_TEXT = /\bhttps?:\/\/[^\s)<>"]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\/[^\s)<>"]*/i;
/** A bare domain ("northpixel.studio") counts as a link for the website only. */
const DOMAIN_IN_TEXT = /(?<![@\w.-])(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\b/i;

const linkIn = (text: string, bareDomain: boolean): string | null => {
  const found =
    text.match(URL_IN_TEXT)?.[0] ?? (bareDomain ? text.match(DOMAIN_IN_TEXT)?.[0] : null);
  return found ? found.replace(/[.,;:!?]+$/, "") : null;
};

/**
 * The owner's answer for a one-answer kind from the business info (only checked entries are
 * passed in): the link from the first entry about it (titles first, then contents); for the menu,
 * else a short answer (its words). Null when there's nothing: no row, nothing invented.
 */
export function ownerAnswerFrom(
  kind: OneAnswerKind,
  entries: { title: string; content: string }[],
): OwnerAnswer {
  const topic = ONE_ANSWER[kind].topic;
  const about = [
    ...entries.filter((e) => topic.test(e.title)),
    ...entries.filter((e) => !topic.test(e.title) && topic.test(e.content)),
  ];
  for (const e of about) {
    const link = linkIn(e.content, kind === "info");
    if (link) return { link, answer: null, from: e.title.trim() || undefined };
  }
  if (kind !== "menu") return null;
  const short = about.find((e) => e.content.trim() && e.content.trim().length <= MENU_ANSWER_MAX);
  return short
    ? { link: null, answer: short.content.trim(), from: short.title.trim() || undefined }
    : null;
}

/** The small line under a one-answer row: which Business info answer it's built from (board round 3). */
export function oneAnswerWhere(from: string | undefined): string {
  const title = from?.replace(/\s+/g, " ").trim().slice(0, 60);
  return title
    ? `From your answer "${title}" · on all your posts`
    : "One answer for everyone · on all your posts";
}

/** The owner's menu answer (round 2's name for the food case). */
export const menuAnswerFrom = (entries: { title: string; content: string }[]): OwnerAnswer =>
  ownerAnswerFrom("menu", entries);

/** What the owner switched on, as the browser sends it (re-checked on the server). */
export const suggestionPickSchema = z.object({
  kind: z.enum(SUGGESTION_KINDS),
  message: z.string().trim().min(1).max(900),
});
export type SuggestionPick = z.infer<typeof suggestionPickSchema>;

/** The owner's answer to them (decideSuggestionsAction). */
export const suggestionsDecisionSchema = z.object({
  decision: z.enum(["on", "not_now"]),
  /** The Zernio account the read was of (re-checked as this brand's own). */
  accountId: z.string().min(1).max(100),
  picks: z.array(suggestionPickSchema).max(3),
});

/** The keyword each comment kind listens for (round 3: per business type). */
export const SUGGESTION_WORD: Record<Exclude<SuggestionKind, "story_thanks">, string> = {
  menu: ONE_ANSWER.menu.word,
  book: ONE_ANSWER.book.word,
  shop: ONE_ANSWER.shop.word,
  view: ONE_ANSWER.view.word,
  quote: ONE_ANSWER.quote.word,
  info: ONE_ANSWER.info.word,
  giveaway: "WIN",
};

const isOneAnswer = (kind: SuggestionKind): kind is OneAnswerKind =>
  (ONE_ANSWER_KINDS as readonly string[]).includes(kind);

/**
 * The Zernio automation for a switched-on suggestion (account-wide), or null for the giveaway,
 * which waits for the next post (the composer's word, part C).
 */
export function suggestionAutomation(
  pick: SuggestionPick,
  accountId: string,
): CommentAutomationInput | null {
  const dmMessage = placeholders(pick.message);
  if (isOneAnswer(pick.kind)) {
    return {
      name: ONE_ANSWER[pick.kind].name,
      accountId,
      keywords: [SUGGESTION_WORD[pick.kind]],
      matchMode: "word",
      dmMessage,
      once: true,
    };
  }
  if (pick.kind === "story_thanks") {
    // A mention carries no text and no post: no keywords, no platformPostId (Zernio docs).
    return {
      name: "Thank story mentions",
      accountId,
      trigger: "story_mention",
      keywords: [],
      matchMode: "contains",
      dmMessage,
      once: true,
    };
  }
  return null;
}
