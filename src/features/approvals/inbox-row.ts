import { isEmailPlatform } from "@/features/inbox";
import { messageWords } from "./attachments";
import { needsOwner, type InboxConversation, type InboxEntry } from "./inbox-data";
import { CLOSING_SOON_MS, rowCountLabel, windowLeft } from "./inbox-groups";
import { rowNote, rowState } from "./row-note";

// One Inbox row (design.md §1 rules 2 and 4): who · what they said · what happens next. Pure: the
// website's list and the phone app's both read a row with this.

/** Inbox by sender (26 Nov): what a row knows beyond its latest message. */
export type RowMeta = Pick<
  InboxConversation,
  "newMessages" | "threads" | "posts" | "messages" | "latestAt" | "automated"
>;

export function inboxRow(
  entry: InboxEntry & { status: string },
  meta: RowMeta | undefined,
  now: Date,
) {
  const needs = needsOwner(entry.status) && !meta?.automated;
  const note = meta?.automated
    ? { tone: "none" as const, label: undefined, text: "Automated sender" }
    : rowNote(entry);
  const email = isEmailPlatform(entry.platform);
  const count = meta
    ? meta.automated
      ? meta.threads > 1
        ? `${meta.threads} threads`
        : null
      : rowCountLabel({ ...meta, kind: entry.kind, email })
    : null;
  return {
    /** The honey dot: the owner has to act. */
    needs,
    name: entry.authorName ?? "A customer",
    /** "3 new", in honey while some are new. */
    count,
    countNew: !!meta && meta.newMessages > 0 && !meta.automated,
    at: meta?.latestAt ?? entry.receivedAt,
    subject: entry.subject ?? null,
    words: messageWords(entry.text, entry.attachments ?? []),
    /** The honeycomb on the third line. */
    state: meta?.automated ? ("off" as const) : rowState(entry.status, note.tone),
    note: note.label ? `${note.label} · ${note.text}` : note.text,
    // The DM window (honey when under 3 hours), while the owner can still answer.
    left: needs ? windowLeft(entry.dmWindowClosesAt, now) : null,
    closingSoon:
      !!entry.dmWindowClosesAt &&
      Date.parse(entry.dmWindowClosesAt) - now.getTime() <= CLOSING_SOON_MS,
  };
}
