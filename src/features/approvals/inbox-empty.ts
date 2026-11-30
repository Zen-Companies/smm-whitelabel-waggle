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

/** Where "Connect an account" goes: setup's Connect step until setup is finished, then Settings. */
export function connectTarget(setupDone: boolean): string {
  return setupDone ? settingsHref("accounts") : "/welcome";
}
