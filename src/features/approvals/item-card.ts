import { inboxRules } from "@/lib/social/platforms";
import type { InboxEntry } from "./inbox-data";

// The card under an open conversation in the Inbox (design v2): what the owner can do with it, or
// what happened to it. Pure: the website's Inbox and the phone app's both choose with this.

export type ItemCard =
  /** From an automated sender: Waggle doesn't answer these. */
  | "automated"
  /** T82b: a missed call or voicemail: listen, call back, mark handled. Never a reply. */
  | "call"
  /** First connect (20 Nov): the reply is written when it's opened. */
  | "draft-on-open"
  | "approval"
  /** T40: a spam comment comes to the owner to hide; it's never answered. */
  | "spam"
  /** T67: a WhatsApp chat past its 24 hours can only be restarted with an approved template. */
  | "whatsapp-window"
  /** Handed to the owner, or couldn't be read, written or sent. */
  | "held"
  /** T40: a comment hidden on its post, or spam that's dealt with: Unhide. */
  | "spam-comment"
  /** T42: a review's reply went up on the page. */
  | "review"
  /** T41: a comment answered in DM. */
  | "dm-reply"
  /** What happened, in one line (answered, sending, handled, still being read). */
  | "sent";

/** The cards that are actions: only people who answer the replies use them (T55). */
export const ACTION_CARDS: readonly ItemCard[] = [
  "call",
  "draft-on-open",
  "approval",
  "spam",
  "whatsapp-window",
  "held",
];

export interface ItemCardFacts {
  /** Inbox by sender (26 Nov): the row is an automated sender's. */
  automated: boolean;
  /** heldReason(), for an escalated or failed message. */
  reason: string | null;
  /** whatsappWindowClosed(). */
  whatsappClosed: boolean;
}

export function itemCard(entry: InboxEntry & { status: string }, facts: ItemCardFacts): ItemCard {
  if (facts.automated) return "automated";
  const held = entry.status === "escalated" || entry.status === "failed";
  if (entry.kind === "call") return "call";
  if (entry.status === "awaiting_draft") return "draft-on-open";
  if (entry.status === "awaiting_approval") return "approval";
  if (
    held &&
    facts.reason === "spam" &&
    entry.category === "spam" &&
    entry.kind === "comment" &&
    inboxRules(entry.platform).hide
  ) {
    return "spam";
  }
  if (facts.whatsappClosed) return "whatsapp-window";
  if (held) return "held";
  if (
    entry.kind === "comment" &&
    inboxRules(entry.platform).hide &&
    (entry.hiddenOnPlatformAt ||
      (entry.category === "spam" && (entry.status === "ignored" || entry.status === "handled")))
  ) {
    return "spam-comment";
  }
  if (entry.kind === "review") return "review";
  if (entry.kind === "comment" && entry.draft?.replyVia === "dm") return "dm-reply";
  return "sent";
}
