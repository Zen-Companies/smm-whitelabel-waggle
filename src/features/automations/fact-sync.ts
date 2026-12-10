import type { CommentAutomation, CommentAutomationInput } from "@/lib/social/types";
import { httpsLink, LINK_FACTS, linksIn, sameLink, type LinkFact } from "./chat";
import type { HeldFact } from "./holds";

// Teach redesign part 3, decision 13 (10 Dec): a Business info fact an automation sends (booking
// link, menu link or photo, website, shop link) changes, and every automation using it changes
// with it, at once. Zernio keeps a copy of the DM, so "uses" is read from the automation itself:
// it holds the old link (in its message, public reply or button) or the old photo. One the owner
// wrote by hand without that fact doesn't hold it, so it's never touched. Pure, tested.

/** The facts as Business info has them now (links as written; the photo's public URL). */
export interface FactSnapshot {
  links: Partial<Record<LinkFact, string>>;
  menuPhoto: string | null;
}

export interface FactChange {
  fact: HeldFact;
  from: string;
  /** null: removed. */
  to: string | null;
}

const valueOf = (s: FactSnapshot, fact: HeldFact): string | null =>
  fact === "menu_photo" ? s.menuPhoto : (s.links[fact] ?? null);

const same = (fact: HeldFact, a: string, b: string) =>
  fact === "menu_photo" ? a === b : sameLink(a, b);

export const HELD_FACTS: readonly HeldFact[] = [...LINK_FACTS, "menu_photo"];

/** Pure: the facts that changed or went (a new fact changes no automation: none holds it). */
export function factChanges(before: FactSnapshot, after: FactSnapshot): FactChange[] {
  const out: FactChange[] = [];
  for (const fact of HELD_FACTS) {
    const from = valueOf(before, fact);
    const to = valueOf(after, fact);
    if (from && (!to || !same(fact, from, to))) out.push({ fact, from, to });
  }
  return out;
}

/** Pure: the fact's value now, or null (for putting a held automation back). */
export const factValue = valueOf;

type Holding = Pick<CommentAutomation, "dmMessage" | "commentReply" | "button" | "dmMedia">;

/** Pure: whether an automation sends this fact's value. */
export function usesFact(a: Holding, fact: HeldFact, value: string): boolean {
  if (fact === "menu_photo") return a.dmMedia?.url === value;
  const texts = [a.dmMessage ?? "", a.commentReply ?? ""];
  return (
    texts.some((t) => linksIn(t).some((l) => sameLink(l, value))) ||
    (!!a.button && sameLink(a.button.url, value))
  );
}

/** Pure: every link in a text that is `from`, swapped for `to`. */
function swapLinks(text: string, from: string, to: string): string {
  let out = text;
  for (const l of new Set(linksIn(text))) {
    if (sameLink(l, from)) out = out.split(l).join(to);
  }
  return out;
}

/** Pure: a listed automation as an update (what Waggle sends back; the rest stays in Zernio). */
export function inputOf(a: CommentAutomation): CommentAutomationInput {
  return {
    name: a.name,
    accountId: a.accountId,
    keywords: a.keywords,
    matchMode: a.matchMode,
    ...(a.dmMessage ? { dmMessage: a.dmMessage } : {}),
    ...(a.button ? { button: a.button } : {}),
    ...(a.commentReply ? { commentReply: a.commentReply } : {}),
    once: a.once,
  };
}

/** Pure: the automation with the fact's old value swapped for the new one. */
export function rewritten(
  a: CommentAutomation,
  change: { fact: HeldFact; from: string; to: string },
): CommentAutomationInput {
  const base = inputOf(a);
  if (change.fact === "menu_photo") return { ...base, dmMedia: { type: "image", url: change.to } };
  return {
    ...base,
    ...(a.dmMessage ? { dmMessage: swapLinks(a.dmMessage, change.from, change.to) } : {}),
    ...(a.commentReply ? { commentReply: swapLinks(a.commentReply, change.from, change.to) } : {}),
    ...(a.button && sameLink(a.button.url, change.from)
      ? { button: { title: a.button.title, url: httpsLink(change.to) } }
      : {}),
  };
}
