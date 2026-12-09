import { z } from "zod";
import type { CommentAutomationInput } from "@/lib/social/types";
import { canDm, placeholders } from "./comment-dm";

// Automations round 2 (board "Automations, round 2: one answer vs per post", approved 9 Dec):
// after the 30-day read, "Waggle can do these on its own". Only questions with one true answer for
// everyone become an account-wide automation (the menu link, thanks for a story mention, and a
// giveaway for a quiet account). Price-type questions depend on the post, so they stay with
// Waggle's replies (which read the post) and only get a ✓ line. No AI: the messages are templates
// filled with the owner's own answers. Pure, tested.

export const SUGGESTION_KINDS = ["menu", "story_thanks", "giveaway"] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];

/** At most this many rows on the screen (the ✓ prices line counts as one). */
export const SUGGESTIONS_MAX = 3;
/** Fewer messages than this in 30 days: a quiet account (the giveaway is suggested). */
export const QUIET_MESSAGES = 5;
/** A menu answer longer than this isn't pasted into a DM (only a link is). */
export const MENU_ANSWER_MAX = 300;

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

/** What the read found, counted by the setup feature from the pulled messages. */
export interface ReadSignals {
  /** The read account's platform. */
  platform: string;
  /** Comments and DMs found in the last 30 days. */
  messages: number;
  /** People who asked for the menu. */
  menuAsks: number;
  /** People who asked about prices in a comment, and on how many different posts. */
  priceAsks: number;
  pricePosts: number;
  /** Story mentions seen; null: the read can't tell (Waggle doesn't read story mentions). */
  storyMentions: number | null;
  /** The owner's menu answer from the business info (a link, else a short answer). */
  menu: { link: string | null; answer: string | null } | null;
  businessName: string | null;
}

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/** The DM for each kind, from the owner's own words (no AI, nothing invented). */
export function suggestionMessage(
  kind: SuggestionKind,
  input: { menu?: ReadSignals["menu"]; businessName?: string | null },
): string | null {
  if (kind === "menu") {
    const what = input.menu?.link ?? input.menu?.answer ?? null;
    return what ? `Here's our menu, {first name}: ${what}` : null;
  }
  if (kind === "story_thanks") {
    const name = input.businessName?.trim();
    return `Thank you for the shout-out, {first name}! 💛${name ? ` See you at ${name}.` : ""}`;
  }
  return "You're in, {first name}! Winner picked Friday 🎉";
}

/**
 * The screen's rows, or null when nothing fits (the screen is skipped). Story mentions are
 * Instagram only (Zernio); when the read can't tell whether anyone mentioned the account, it's
 * still suggested on Instagram, without a count.
 */
export function suggestAutomations(s: ReadSignals): SuggestionsScreen | null {
  const rows: AutomationSuggestion[] = [];
  const dm = canDm(s.platform);
  const menuMessage = suggestionMessage("menu", { menu: s.menu });
  if (dm && s.menuAsks > 0 && menuMessage) {
    rows.push({
      kind: "menu",
      why: `${people(s.menuAsks)} asked for your menu`,
      title: "Send the menu to anyone who comments MENU",
      message: menuMessage,
      where: "One answer for everyone · on all your posts",
      on: true,
    });
  }
  if (s.platform === "instagram" && s.storyMentions !== 0) {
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

/** "Can I see your menu?", "menu po", "carta"… (any language the owners see most). */
const MENU = /\b(menu|menus|men[uú]|carta|price ?list|pricelist)\b/i;

export const asksForMenu = (text: string): boolean => MENU.test(text);

const URL_IN_TEXT = /\bhttps?:\/\/[^\s)<>"]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\/[^\s)<>"]*/i;

/**
 * The owner's menu answer from the business info: the first entry about the menu with a link
 * (the link alone), else a short one (its words). Only checked answers are passed in.
 */
export function menuAnswerFrom(entries: { title: string; content: string }[]): ReadSignals["menu"] {
  const about = entries.filter((e) => MENU.test(e.title) || MENU.test(e.content));
  for (const e of about) {
    const link = e.content.match(URL_IN_TEXT)?.[0]?.replace(/[.,;:!?]+$/, "");
    if (link) return { link, answer: null };
  }
  const short = about.find((e) => e.content.trim() && e.content.trim().length <= MENU_ANSWER_MAX);
  return short ? { link: null, answer: short.content.trim() } : null;
}

/** What the owner switched on, as the browser sends it (re-checked on the server). */
export const suggestionPickSchema = z.object({
  kind: z.enum(SUGGESTION_KINDS),
  message: z.string().trim().min(1).max(900),
});
export type SuggestionPick = z.infer<typeof suggestionPickSchema>;

/** The keyword each comment kind listens for. */
export const SUGGESTION_WORD: Record<Exclude<SuggestionKind, "story_thanks">, string> = {
  menu: "MENU",
  giveaway: "WIN",
};

/**
 * The Zernio automation for a switched-on suggestion (account-wide), or null for the giveaway,
 * which waits for the next post (the composer's word, part C).
 */
export function suggestionAutomation(
  pick: SuggestionPick,
  accountId: string,
): CommentAutomationInput | null {
  const dmMessage = placeholders(pick.message);
  if (pick.kind === "menu") {
    return {
      name: "Send the menu: comment MENU",
      accountId,
      keywords: [SUGGESTION_WORD.menu],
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
