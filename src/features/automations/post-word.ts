import { z } from "zod";
import type { CommentAutomationInput } from "@/lib/social/types";
import { placeholders } from "./comment-dm";

// Automations round 2, part C (approved 9 Dec): "Comment a word to get the details by DM" in the
// post composer, off by default (decision 2). The word is suggested from the caption and the DM
// is written from it, as a template (no AI: nothing the owner didn't write). Once the post is live
// and its platform post id is known, a Zernio comment automation is made for that post only
// (`platformPostId`). Pure, tested.

/** The small line under the message. */
export const POST_WORD_LINE = "Written from this post and your prices";

/** Platforms whose comment automations send a DM (Zernio: Instagram and Facebook). */
export const POST_WORD_PLATFORMS = new Set(["instagram", "facebook"]);

// Words that start captions but never name the product ("New Ube Latte, only ₱180 this week!
// Available at both branches." suggested BRANCHES, the longest word, staging test 9 Dec).
const STOP = new Set(
  [
    "about",
    "after",
    "again",
    "all",
    "also",
    "and",
    "are",
    "available",
    "back",
    "best",
    "both",
    "branch",
    "branches",
    "but",
    "can",
    "check",
    "come",
    "day",
    "days",
    "dont",
    "enjoy",
    "every",
    "everything",
    "for",
    "free",
    "from",
    "get",
    "grab",
    "happy",
    "has",
    "have",
    "hello",
    "here",
    "hey",
    "hi",
    "introducing",
    "its",
    "join",
    "just",
    "last",
    "let",
    "lets",
    "love",
    "meet",
    "more",
    "most",
    "new",
    "not",
    "now",
    "off",
    "only",
    "order",
    "other",
    "our",
    "out",
    "slice",
    "some",
    "store",
    "stores",
    "that",
    "the",
    "their",
    "there",
    "these",
    "they",
    "this",
    "today",
    "tomorrow",
    "try",
    "visit",
    "was",
    "week",
    "weekend",
    "what",
    "when",
    "where",
    "which",
    "while",
    "who",
    "why",
    "will",
    "with",
    "yes",
    "you",
    "your",
  ].map((w) => w.toUpperCase()),
);

/** Longest word that's still easy to type in a comment. */
const WORD_MAX = 12;
/** How far into the caption a product name is looked for ("near the start"). */
const NEAR_START = 12;
export const POST_WORD_FALLBACK = "INFO";

/**
 * Pure: a short uppercase word from the caption (2 to 12 letters or digits). A hashtag first (the
 * owner chose it); else the first capitalised word near the start that isn't a common one (the
 * product's name: "New Ube Latte…" → UBE); else the first sentence's longest uncommon word of 4
 * or more letters (a caption in lower case: "ube cheesecake…" → CHEESECAKE); else INFO. Prices
 * and numbers are never picked.
 */
export function suggestPostWord(caption: string): string {
  const tag = caption.match(/#([\p{L}\p{N}]{3,12})\b/u)?.[1];
  if (tag && !/^\d+$/.test(tag)) return tag.toUpperCase();
  const text = caption.replace(/https?:\/\/\S+/g, " ").replace(/[#@][\p{L}\p{N}_.]+/gu, " ");
  const uncommon = (w: string) => !STOP.has(w.replace(/['’]/g, "").toUpperCase());
  const words = (text.match(/\p{L}+(?:['’]\p{L}+)*/gu) ?? []).filter(
    (w) => w.length <= WORD_MAX && !/['’]/.test(w),
  );
  const named = words
    .slice(0, NEAR_START)
    .find((w) => w.length >= 3 && /^\p{Lu}/u.test(w) && uncommon(w));
  if (named) return named.toUpperCase();
  const first = text.split(/[.!?\n]+/).find((part) => /\p{L}/u.test(part)) ?? "";
  let best = "";
  for (const w of first.match(/\p{L}+/gu) ?? []) {
    if (w.length >= 4 && w.length <= WORD_MAX && uncommon(w) && w.length > best.length) best = w;
  }
  return best ? best.toUpperCase() : POST_WORD_FALLBACK;
}

/** The caption without hashtags, @mentions, links and a leading emoji, on one line. */
export function captionForDm(caption: string, max = 600): string {
  const text = caption
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[#@][\p{L}\p{N}_.]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[^\p{L}\p{N}₱$€£]+/u, "")
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return (end > max / 2 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, "")}…`).trim();
}

/** Pure: "Hi {first name}! <the caption>" (the owner edits it before posting if they like). */
export function postWordMessage(caption: string): string {
  const body = captionForDm(caption);
  return body ? `Hi {first name}! ${body}` : "Hi {first name}! ";
}

/** What the composer sends when the word is switched on. */
export const postWordSchema = z.object({
  word: z
    .string()
    .trim()
    .min(2, "Pick a word of at least 2 letters.")
    .max(30, "Keep the word under 30 characters.")
    .regex(/^[\p{L}\p{N}]+$/u, "One word, letters and numbers only.")
    .transform((w) => w.toUpperCase()),
  message: z
    .string()
    .trim()
    .min(1, "Write the message they get.")
    .max(900, "Keep the message under 900 characters."),
});
export type PostWord = z.infer<typeof postWordSchema>;

/** Pure: the composer's fields (`postWordOn`, `postWord`, `postWordMessage`), or null when off. */
export function parsePostWord(
  get: (k: string) => FormDataEntryValue | null,
): { ok: true; value: PostWord | null } | { ok: false; error: string } {
  if (get("postWordOn") !== "yes") return { ok: true, value: null };
  const parsed = postWordSchema.safeParse({
    word: String(get("postWord") ?? ""),
    message: String(get("postWordMessage") ?? ""),
  });
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, error: parsed.error.issues[0].message };
}

/** Pure: the post's own automation for one account, once the post is live there. */
export function postWordAutomation(input: {
  word: PostWord;
  accountId: string;
  platformPostId: string;
  caption: string;
}): CommentAutomationInput {
  const label = captionForDm(input.caption, 40) || "This post";
  return {
    name: `${label}: comment ${input.word.word}`.slice(0, 100),
    accountId: input.accountId,
    platformPostId: input.platformPostId,
    postTitle: captionForDm(input.caption, 80) || undefined,
    keywords: [input.word.word],
    matchMode: "word",
    dmMessage: placeholders(input.word.message),
    once: true,
  };
}
