import { z } from "zod";
import { senderKeyFor } from "./sender-key";
import { isIgnorableStatus, type IgnorableStatus } from "./status";

// Ignore a person (approved 9 Dec, board "Ignore a person"). An Owner or Admin ignores one person
// on one connected account: Waggle never drafts or sends to them, their messages go to Hidden, and
// nothing about them reaches Today, the bell or the emails. The person is the Inbox's sender
// (inbox_senders, one row per account + sender_key), so their DMs and their comments on that
// account are both covered when the platform gives the same id for both. Pure: no I/O.

/** The server accepts an Undo this long after the Ignore (the screen offers it for 6 s). */
export const UNDO_IGNORE_WINDOW_MS = 10 * 60_000;

/** At most this many waiting messages move to Hidden in one Ignore (and come back on Undo). */
export const IGNORE_MAX_ITEMS = 500;

/**
 * The person an inbound item is from, on its account: the key stored when it arrived
 * (inbound_items.sender_key, the platform's id for DMs and comments, an address for email);
 * without one, the same rule as at arrival (senderKeyFor). Reviews and calls have no person
 * (each is its own row), so they can't be ignored.
 */
export function senderKeyOf(item: {
  kind: string;
  senderKey?: string | null;
  /** DMs: the conversation's participant id (the platform's sender id). */
  participantExternalId?: string | null;
  /** Comments: the commenter's handle, when no id came with it. */
  authorName?: string | null;
  email?: boolean;
}): string | null {
  if (item.kind !== "dm" && item.kind !== "comment") return null;
  const stored = item.senderKey?.trim();
  if (stored) return stored;
  if (item.kind === "dm") {
    return senderKeyFor({
      kind: "dm",
      email: item.email ?? false,
      sender: { id: item.participantExternalId ?? null },
    });
  }
  return senderKeyFor({ kind: "comment", authorName: item.authorName ?? null });
}

/**
 * Settings › Ignored people's name for a person (staging test, 9 Dec: it showed "Sam Rivera" one
 * day and "sam.rivera" the next, from whichever message came last). The DM conversation's name,
 * the one the Inbox conversation shows, wins over a comment's handle; then their latest message's
 * name; then "A customer".
 */
export function ignoredPersonName(input: {
  conversationName: string | null | undefined;
  latestAuthorName: string | null | undefined;
}): string {
  return input.conversationName?.trim() || input.latestAuthorName?.trim() || "A customer";
}

/** Whether a sender row says the person is ignored now. */
export function isIgnoredSender(row: { ignored_at: string | null } | null | undefined): boolean {
  return !!row?.ignored_at;
}

/** One message the Ignore moved to Hidden, with what Undo needs to put it back (ids only). */
export const hiddenItemSchema = z.object({
  itemId: z.uuid(),
  from: z.string().refine(isIgnorableStatus),
  /** Drafts that were waiting on it, dropped (rejected) by the Ignore, never sent. */
  draftIds: z.array(z.uuid()),
});
export type HiddenItem = { itemId: string; from: IgnorableStatus; draftIds: string[] };

/** The Ignore's audit row details, as Undo reads them back (anything else is ignored). */
export const ignoreAuditSchema = z.object({
  itemId: z.uuid(),
  socialAccountId: z.uuid(),
  hidden: z.array(hiddenItemSchema).max(IGNORE_MAX_ITEMS),
});

/**
 * What Undo puts back: the messages the Ignore hid that are still hidden now (one that moved on
 * meanwhile, or is gone, stays as it is), each to the status it had and with its dropped drafts.
 */
export function undoPlan(
  hidden: { itemId: string; from: string; draftIds: string[] }[],
  current: ReadonlyMap<string, string>,
): HiddenItem[] {
  return hidden.flatMap((h) =>
    isIgnorableStatus(h.from) && current.get(h.itemId) === "ignored"
      ? [{ itemId: h.itemId, from: h.from, draftIds: h.draftIds }]
      : [],
  );
}
