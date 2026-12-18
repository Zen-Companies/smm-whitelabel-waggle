import { settingsHref } from "@/lib/routes";
import type { InboxTab } from "./inbox-data";

// Inbox empty tabs (board "Inbox empty tabs", approved 30 Nov): which bee moment an empty Inbox
// shows where a conversation would be. Search and filter empty states stay as they were. Pure.

export type InboxEmptyState =
  /** No account connected: every tab, For you included, offers Connect. */
  | "connect"
  /** For you with nothing waiting: the caught-up bee and what Waggle did today. */
  | "caught-up"
  /** Answered with nothing sent yet. */
  | "no-replies"
  /** Hidden with nothing in it. */
  | "nothing-hidden";

export interface InboxEmptyFacts {
  /** Connected accounts on the brand. */
  accounts: number;
  tab: InboxTab;
  /** A search is on (?q=). */
  searching: boolean;
  /** Filters on (platforms, types, flags, post). */
  filterCount: number;
  /** For you's Updates & newsletters view. */
  updatesView: boolean;
  /** Answered's "by" choice ("all" when none). */
  by: string;
  /** Rows in the list. */
  rows: number;
  /** A conversation is open anyway (from a notification or an older link). */
  open: boolean;
}

export function inboxEmptyState(f: InboxEmptyFacts): InboxEmptyState | null {
  if (f.accounts === 0) return "connect";
  if (f.searching || f.updatesView || f.filterCount > 0 || f.rows > 0) return null;
  if (f.tab === "for_you") return "caught-up";
  if (f.open || f.by !== "all") return null;
  return f.tab === "answered" ? "no-replies" : "nothing-hidden";
}

/** Pure: an empty list's line when there's no bee (Answered by someone, Updates, Hidden). */
export function emptyListLine(f: Pick<InboxEmptyFacts, "tab" | "updatesView" | "by">): string {
  return f.updatesView
    ? "No automated senders yet."
    : f.tab === "ignored"
      ? "Spam Waggle hid and messages that needed no reply show up here. Anything here can go back to For you."
      : f.by === "auto"
        ? "Nothing has gone out on its own yet."
        : f.by !== "all"
          ? "Nothing here yet."
          : "Replies that went out show up here.";
}

/** Where "Connect an account" goes: setup's Connect step until setup is finished, then Settings. */
export function connectTarget(setupDone: boolean): string {
  return setupDone ? settingsHref("accounts") : "/connect";
}
