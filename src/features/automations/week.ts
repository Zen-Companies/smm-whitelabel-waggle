import type {
  CommentAutomation,
  CommentAutomationLogEntry,
  CommentTrigger,
} from "@/lib/social/types";

// Automations round 2 (approved 9 Dec): what each automation did this week, from Zernio's run logs
// (`GET /v1/comment-automations/{id}/logs`), for Teach Waggle › Automations ("This post · this
// week: 18 sent · last 2 h ago") and Today's "On its own this week". "This week" is the last 7
// days. Pure, tested.

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const weekStart = (now: Date): Date => new Date(now.getTime() - WEEK_MS);

export interface AutomationWeek {
  sent: number;
  failed: number;
  /** The latest DM sent this week (ISO), or null. */
  lastAt: string | null;
}

/** Pure: this week's sent and failed DMs of one automation's log entries (newest first or not). */
export function automationWeek(entries: CommentAutomationLogEntry[], now: Date): AutomationWeek {
  const since = weekStart(now).getTime();
  let sent = 0;
  let failed = 0;
  let lastAt: string | null = null;
  for (const e of entries) {
    const at = e.at ? Date.parse(e.at) : NaN;
    if (!Number.isFinite(at) || at < since || at > now.getTime() + 60_000) continue;
    if (e.status === "sent") {
      sent += 1;
      if (!lastAt || at > Date.parse(lastAt)) lastAt = e.at;
    } else if (e.status === "failed") failed += 1;
  }
  return { sent, failed, lastAt };
}

/** Pure: whether a page of entries (newest first) already reaches back past the week. */
export function reachesPastWeek(entries: CommentAutomationLogEntry[], now: Date): boolean {
  const since = weekStart(now).getTime();
  return entries.some((e) => e.at && Date.parse(e.at) < since);
}

/** "just now", "5 min ago", "2 h ago", "yesterday", "3 days ago". */
export function lastAgo(iso: string, now: Date): string {
  const ms = Math.max(0, now.getTime() - Date.parse(iso));
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

/** "This post" / "All posts" (a story mention has no post: null). */
export function automationWhere(a: {
  trigger: CommentTrigger;
  platformPostId: string | null;
}): string | null {
  if (a.trigger === "story_mention") return null;
  return a.platformPostId ? "This post" : "All posts";
}

/**
 * Pure: the row's line on Teach Waggle › Automations. "This post · this week: 18 sent · last 2 h
 * ago", "All posts · this week: 5 sent · 1 couldn't send", "This week: 5 sent · last yesterday".
 * A failure is said instead of the last time.
 */
export function weekLine(
  a: { trigger: CommentTrigger; platformPostId: string | null },
  week: AutomationWeek,
  now: Date,
): string {
  const where = automationWhere(a);
  const head = `${where ? `${where} · this week` : "This week"}: ${week.sent} sent`;
  if (week.failed) return `${head} · ${week.failed} couldn't send`;
  return week.lastAt ? `${head} · last ${lastAgo(week.lastAt, now)}` : head;
}

export interface AutomationsWeekCounts {
  /** DMs sent from comment words (every post, or one post). */
  details: number;
  storyThanks: number;
  quietLeads: number;
}

/** Pure: Today's counts from each automation's week, and the quiet leads followed up. */
export function automationsWeekCounts(
  weeks: { automation: Pick<CommentAutomation, "trigger">; week: AutomationWeek }[],
  quietLeads: number,
): AutomationsWeekCounts {
  let details = 0;
  let storyThanks = 0;
  for (const { automation, week } of weeks) {
    if (automation.trigger === "story_mention") storyThanks += week.sent;
    else details += week.sent;
  }
  return { details, storyThanks, quietLeads };
}

/** Pure: Today's rows, only those that ran ("23 got details by DM from your comments"). */
export function automationsWeekRows(c: AutomationsWeekCounts): { count: number; line: string }[] {
  const rows: { count: number; line: string }[] = [];
  if (c.details) rows.push({ count: c.details, line: "got details by DM from your comments" });
  if (c.storyThanks) {
    rows.push({
      count: c.storyThanks,
      line: c.storyThanks === 1 ? "story mention thanked" : "story mentions thanked",
    });
  }
  if (c.quietLeads) {
    rows.push({
      count: c.quietLeads,
      line: c.quietLeads === 1 ? "quiet lead followed up" : "quiet leads followed up",
    });
  }
  return rows;
}

/**
 * Today's and the no-card home's title over those rows (board "RAutomationsPage", 11 Dec; was
 * "On its own this week": "on its own" is kept for Waggle's AI replies only).
 */
export const AUTOMATIONS_WEEK_TITLE = "Automations this week";

/**
 * Pure: My automations' one line, or null when nothing ran ("This week · 18 got details by DM ·
 * 4 story mentions thanked · 2 quiet leads followed up").
 */
export function automationsWeekLine(c: AutomationsWeekCounts): string | null {
  const parts = automationsWeekRows(c).map((r) =>
    r.line === "got details by DM from your comments"
      ? `${r.count} got details by DM`
      : `${r.count} ${r.line}`,
  );
  return parts.length ? ["This week", ...parts].join(" · ") : null;
}
