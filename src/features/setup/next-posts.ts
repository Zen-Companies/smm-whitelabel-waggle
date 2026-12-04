// Quiet accounts, part 3 (board "Quiet accounts: the whole flow", approved 4 Dec): step 5 "Your
// next 3 posts are ready", 6a (the plan page and checkout leading with the posts), "You're on
// Solo" with the posts scheduled, and 6b "What's waiting" (Option A) where the saved posts go out
// one at a time, free. The words, the days as the screens say them, and the one-post-each rule.
// Pure, tested; client-safe.

import { platformLabel, platformOf } from "@/lib/social/platforms";
import { canFirstPost } from "./first-post";

/** Worker Bee writes this many posts on step 5. */
export const NEXT_POSTS = 3;

export const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const WEEKDAY_LONG = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** A saved post's day and time, as the owner's clock says them ("2026-12-08", "07:30"). */
export interface PlanTime {
  day: string;
  time: string;
}

/** 0 = Monday, as the analytics' slots count them. */
export function weekdayOf(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** { weekday: "Tue", date: 8, month: "Dec" }: the date tile on step 5. */
export function dayParts(day: string): { weekday: string; date: number; month: string } {
  const [, m, d] = day.split("-").map(Number);
  return { weekday: WEEKDAY_SHORT[weekdayOf(day)], date: d, month: MONTHS[m - 1] ?? "" };
}

/** "07:30" → "7:30 AM", "08:00" → "8:00 AM". */
export function clockWords(time: string): string {
  const [h, mi] = time.split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(mi).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "Tue 8 Dec, 7:30 AM" (the success page); without the time: "Tue 8 Dec". */
export function whenWords(t: PlanTime, withTime = true): string {
  const p = dayParts(t.day);
  const day = `${p.weekday} ${p.date} ${p.month}`;
  return withTime ? `${day}, ${clockWords(t.time)}` : day;
}

/**
 * The checkout page's line (6a): "Tue 8, Fri 11, Tue 15 Dec". The month once at the end when all
 * are in the same month, else after each day.
 */
export function daysList(days: readonly string[]): string {
  const parts = days.map(dayParts);
  if (!parts.length) return "";
  const oneMonth = parts.every((p) => p.month === parts[0].month);
  if (oneMonth) {
    return `${parts.map((p) => `${p.weekday} ${p.date}`).join(", ")} ${parts[0].month}`;
  }
  return parts.map((p) => `${p.weekday} ${p.date} ${p.month}`).join(", ");
}

const andList = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const h12 = (h: number) => (h % 12 === 0 ? 12 : h % 12);
const half = (h: number) => (h < 12 || h === 24 ? "AM" : "PM");

/** "7–9 AM", "11 AM–1 PM": from the first post's hour to the hour after the last one. */
export function hoursRange(times: readonly string[]): string {
  const hours = times.map((t) => Number(t.split(":")[0]));
  const start = Math.min(...hours);
  const end = Math.min(Math.max(...hours) + 1, 24);
  if (half(start) === half(end)) return `${h12(start)}–${h12(end)} ${half(end)}`;
  return `${h12(start)} ${half(start)}–${h12(end)} ${half(end)}`;
}

/**
 * Step 5's line under the title. From the account's best time to post: "at your best hours:
 * Tuesday and Friday, 7–9 AM" (the phone: "Tue and Fri"). Plain defaults are "good hours", never
 * "your best hours" (board, What the app needs).
 */
export function hoursWords(
  times: readonly PlanTime[],
  best: boolean,
): { long: string; short: string } {
  if (!best || !times.length) {
    return { long: "Written by Worker Bee, at good hours.", short: "At good hours." };
  }
  const days = [...new Set(times.map((t) => weekdayOf(t.day)))].sort((a, b) => a - b);
  const range = hoursRange(times.map((t) => t.time));
  return {
    long: `Written by Worker Bee, at your best hours: ${andList(days.map((d) => WEEKDAY_LONG[d]))}, ${range}.`,
    short: `At your best hours: ${andList(days.map((d) => WEEKDAY_SHORT[d]))}, ${range}.`,
  };
}

// --- One post each, by hand, without a card (6b, Option A) -------------------------------------------

/** A post status that never went out: the saved post can go again. */
const NEVER_WENT = ["failed", "cancelled"];

export interface SavedPostState {
  claimedAt: string | null;
  claim: "post_now" | "schedule" | null;
  /** The post it became (posts.status), when known. */
  postStatus: string | null;
}

/** The saved post went out, is on its way, or is scheduled (or it's unclear: never twice). */
export function savedPostTaken(p: SavedPostState): boolean {
  if (!p.claimedAt) return false;
  return !(p.postStatus && NEVER_WENT.includes(p.postStatus));
}

/**
 * Pure: may this saved post go out now, by hand? "paid": not on the no-card start. "free": each of
 * the 3 saved posts once, without a card (the first post's free rule, widened 4 Dec, Option A).
 * "used": it went out or is scheduled already: refused. Nothing else becomes free.
 */
export function savedPostDecision(
  input: SavedPostState & { onFree: boolean },
): "paid" | "free" | "used" {
  if (savedPostTaken(input)) return "used";
  return input.onFree ? "free" : "paid";
}

/**
 * Pure: on payment, schedule this saved post? "schedule": the plan is paid and the post hasn't
 * gone out or been scheduled. "done": already taken (never twice), or the post it became was
 * cancelled in Posts (the owner's choice; onboarding fix 5: opening /setup/scheduled never brings
 * it back). A post the platform refused ("failed") may be scheduled again. "not_paid": wait.
 */
export function scheduleDecision(
  input: SavedPostState & { paid: boolean },
): "schedule" | "done" | "not_paid" {
  if (savedPostTaken(input) || ownerCancelled(input)) return "done";
  return input.paid ? "schedule" : "not_paid";
}

/** The saved post became a post the owner cancelled in Posts. */
export function ownerCancelled(p: SavedPostState): boolean {
  return !!p.claimedAt && p.postStatus === "cancelled";
}

/** Why the jobs route stops looking at a business's saved posts (setup_post_ideas). */
export type ScheduleSkipReason = "no_text_platform" | "refused" | "cancelled";

export interface PaidBill {
  status: string | null;
  plan: string | null;
  first_paid_at: string | null;
  card_checked_at: string | null;
}

/**
 * Pure (onboarding fix 5): whether the jobs route schedules a business's saved posts now, however
 * the owner paid. The same paid check as the success page (a live paid plan), plus: a free month
 * waits until its card passed the check ("card"), and a free month whose first charge failed
 * (past due, never paid) is locked, so nothing is scheduled. next_posts_due() selects the same.
 */
export function paidForScheduling(
  bill: PaidBill | null,
  paidPlanIds: readonly string[],
): "paid" | "card" | "not_paid" {
  if (!bill?.status || !bill.plan || !paidPlanIds.includes(bill.plan)) return "not_paid";
  if (!["trialing", "active", "past_due"].includes(bill.status)) return "not_paid";
  if (bill.status === "past_due" && !bill.first_paid_at) return "not_paid";
  if (bill.status === "trialing" && !bill.card_checked_at) return "card";
  return "paid";
}

/**
 * Pure (onboarding fix 5): what the jobs route does with a business after trying to schedule.
 * "skip": mark its unclaimed saved posts skipped with the reason, so it never holds the queue
 * (Instagram-only or TikTok-only: the saved posts are words, nowhere to post them). "keep": look
 * again next run (not paid after all, or scheduled / claimed already).
 */
export function afterScheduleRun(
  outcome: "not_paid" | "no_account" | "ran",
): { action: "skip"; reason: ScheduleSkipReason } | { action: "keep" } {
  return outcome === "no_account"
    ? { action: "skip", reason: "no_text_platform" }
    : { action: "keep" };
}

/**
 * Pure: the accounts the saved posts are scheduled on: every connected account Waggle can post
 * words to (Facebook, LinkedIn, Google Business…), oldest first; one that needs a photo or video
 * (Instagram, TikTok) only with one (the saved posts are words). Onboarding fix 2: not only
 * Facebook. A platform whose text limit is below the post's length is left out.
 */
export function scheduleTargets<A extends { platform: string; createdAt: string }>(
  accounts: readonly A[],
  hasMedia: boolean,
  textLength = 0,
): A[] {
  return accounts
    .filter((a) => canFirstPost(a.platform))
    .filter((a) => hasMedia || takesWords(a.platform))
    .filter((a) => (platformOf(a.platform)?.post?.textMax ?? 0) >= textLength)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** The platform takes a post of words alone (Facebook, LinkedIn; not Instagram or TikTok). */
export function takesWords(platform: string): boolean {
  const rules = platformOf(platform)?.post;
  return !!rules && !rules.mediaRequired && !rules.videoOnly;
}

/**
 * Pure: the saved posts can't go out on their own here: every connected account Waggle posts to
 * needs a photo or video (TikTok-only, Instagram-only). The offer and What's waiting say
 * "Add a video to each, then post" (TikTok) instead of scheduling them.
 */
export function savedPostsNeedMedia(connected: readonly string[]): boolean {
  const postable = connected.filter(canFirstPost);
  return postable.length > 0 && !postable.some(takesWords);
}

export interface MediaWords {
  short: string;
  long: string;
  /** The button on each saved post: "Add video". */
  button: string;
}

/**
 * Pure: the words when the saved posts need a photo or video each (board "Fix 2", TikTok-only):
 * short "Add a video to each, then post."; long adds why they don't go out on their own. Null
 * when they can be scheduled as words.
 */
export function addMediaWords(connected: readonly string[]): MediaWords | null {
  if (!savedPostsNeedMedia(connected)) return null;
  const video = connected.find((p) => p === "tiktok" || p === "youtube");
  const who = platformLabel(video ?? connected.find(canFirstPost) ?? "instagram");
  const short = video
    ? "Add a video to each, then post."
    : "Add a photo or video to each, then post.";
  return {
    short,
    long: `${short} ${who} needs one, so they don’t go out on their own.`,
    button: video ? "Add video" : "Add a photo",
  };
}

export const SAVED_POST_USED = "This post went out already. Each saved post goes out once.";

// --- Busy owners who want posts ------------------------------------------------------------------------

/**
 * Pure: Today's "Now let's get you known" card (board, Which path: busy path first, people are
 * waiting, then this after answering). For a busy page whose owner wants posts or to be known
 * (engagement or brand), once setup is done, until their first post from it.
 */
export function getKnownCardDue(input: {
  path: string | null;
  want: string | null;
  setupDone: boolean;
  firstPostId: string | null;
}): boolean {
  return (
    input.path === "busy" &&
    (input.want === "engagement" || input.want === "brand") &&
    input.setupDone &&
    !input.firstPostId
  );
}
