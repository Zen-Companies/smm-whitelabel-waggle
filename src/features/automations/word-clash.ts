import type { CommentAutomation } from "@/lib/social/types";

// Teach redesign part 3, decision 7 (10 Dec): the same word in two automations. A one-post
// automation (the post composer's word) wins on its own post: Zernio's docs say "Per-post
// automations take priority on their post" (/comment-automations/create-comment-automation,
// Targeting). Two all-posts automations on one account can't share a word, so Turn on (chat),
// Save (editor), the card's switch and the suggestions refuse with the name of the one that has
// it. Pure, tested.

/** "#Book " and "book" are the same word. */
export const normalWord = (w: string) => w.trim().replace(/^#+/, "").toLowerCase();

type Listed = Pick<
  CommentAutomation,
  "id" | "name" | "accountId" | "trigger" | "platformPostId" | "keywords" | "isActive"
>;

/**
 * Pure: the all-posts automation that already listens for one of these words on the same
 * account, or null. Only an all-posts comment automation can clash; the others it is compared
 * with are on, or switched off by Waggle for a while (`held`: they come back on).
 */
export function wordTakenBy(
  candidate: {
    words: readonly string[];
    accountId: string;
    trigger?: CommentAutomation["trigger"];
    platformPostId?: string | null;
    /** Its own automation ids (an edit or a turn-on of a saved draft). */
    selfIds?: readonly string[];
  },
  automations: readonly Listed[],
  held: ReadonlySet<string> = new Set(),
): { word: string; name: string } | null {
  if ((candidate.trigger ?? "comment") !== "comment" || candidate.platformPostId) return null;
  const words = new Map(candidate.words.map((w) => [normalWord(w), w.trim().replace(/^#+/, "")]));
  words.delete("");
  for (const a of automations) {
    if (candidate.selfIds?.includes(a.id)) continue;
    if (a.accountId !== candidate.accountId || a.trigger !== "comment" || a.platformPostId) {
      continue;
    }
    if (!a.isActive && !held.has(a.id)) continue;
    for (const k of a.keywords) {
      const shown = words.get(normalWord(k));
      if (shown) return { word: shown.toUpperCase(), name: a.name };
    }
  }
  return null;
}

/** The plain line when a word is taken. */
export const wordTakenLine = (t: { word: string; name: string }) =>
  `The word ${t.word} is taken, by “${t.name}”. Pick another word.`;
