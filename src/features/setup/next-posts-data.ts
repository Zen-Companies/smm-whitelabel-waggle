import "server-only";
import { loadBestTimes, toLocalSlot, topSlots } from "@/features/analytics";
import {
  firstChargeAt,
  loadBilling,
  loadPlans,
  NEXT_POSTS_FROM,
  offerTrialDays,
  orgOnFree,
  orgOnPaidPlan,
  TRIAL,
} from "@/features/billing";
import { wallClockIn, zoneOffsetMinutes } from "@/features/publishing";
import { platformLabel } from "@/lib/social/platforms";
import type { ServiceClient } from "@/lib/supabase/service";
import { destinationNames, firstPostDestinations } from "./first-post";
import { loadConnected, loadLivePost, type LivePost } from "./first-post-data";
import {
  clockWords,
  dayParts,
  daysList,
  addMediaWords,
  hoursWords,
  type MediaWords,
  savedPostDecision,
  savedPostTaken,
  scheduleTargets,
  type PlanTime,
} from "./next-posts";
import { dayMonthIn, offerPlatforms, offerSchedule, type OfferPlatform } from "./next-posts-offer";
import { planTimes, type GoodSlot } from "./next-posts-plan";

// What step 5, What's waiting (6b), the checkout page and "You're on Solo" need of the 3 saved
// posts (quiet accounts, part 3), read with the service role after the caller checked the role.

export interface SavedPost {
  id: string;
  position: number;
  title: string;
  text: string;
  day: string;
  time: string;
  timeZone: string;
  bestHours: boolean;
  claimedAt: string | null;
  claim: "post_now" | "schedule" | null;
  postId: string | null;
  postStatus: string | null;
  scheduledFor: string | null;
}

const asClaim = (v: string | null): SavedPost["claim"] =>
  v === "post_now" || v === "schedule" ? v : null;

/** The business's saved posts, in order, with the post each became (if any). */
export async function loadSavedPosts(db: ServiceClient, tenantId: string): Promise<SavedPost[]> {
  const { data } = await db
    .from("setup_post_ideas")
    .select(
      "id, position, title, content, plan_day, plan_time, time_zone, best_hours, claimed_at, claim, post_id",
    )
    .eq("tenant_id", tenantId)
    .order("position");
  const rows = data ?? [];
  const postIds = rows.map((r) => r.post_id).filter((id): id is string => !!id);
  const { data: posts } = postIds.length
    ? await db
        .from("posts")
        .select("id, status, scheduled_for")
        .eq("tenant_id", tenantId)
        .in("id", postIds)
    : { data: [] };
  const byId = new Map((posts ?? []).map((p) => [p.id, p]));
  return rows.map((r) => ({
    id: r.id,
    position: r.position,
    title: r.title,
    text: r.content,
    day: r.plan_day,
    time: r.plan_time.slice(0, 5),
    timeZone: r.time_zone,
    bestHours: r.best_hours,
    claimedAt: r.claimed_at,
    claim: asClaim(r.claim),
    postId: r.post_id,
    postStatus: r.post_id ? (byId.get(r.post_id)?.status ?? null) : null,
    scheduledFor: r.post_id ? (byId.get(r.post_id)?.scheduled_for ?? null) : null,
  }));
}

/**
 * The 3 posts' days and times: the account's best times to post (Zernio's analysis, synced by
 * analytics) when there are any, in the owner's zone; else plain weekday mornings.
 */
export async function planForTenant(
  db: ServiceClient,
  tenantId: string,
  input: { timeZone: string; often: string | null; now: Date },
): Promise<{ times: PlanTime[]; best: boolean }> {
  const slots = await loadBestTimes(db, tenantId).catch(() => null);
  const top = topSlots([...(slots ?? [])], 3);
  const offset = -zoneOffsetMinutes(input.now, input.timeZone);
  const good: GoodSlot[] = top.map((s) => toLocalSlot(s, offset));
  const today = wallClockIn(input.now, input.timeZone).day;
  return {
    times: planTimes({ today, often: input.often, slots: good }),
    best: good.length > 0,
  };
}

/** A saved post as the screens show it. */
export interface SavedPostView {
  id: string;
  title: string;
  text: string;
  weekday: string;
  date: number;
  month: string;
  clock: string;
  /** Went out, is on its way, or is scheduled: Post now is gone. */
  taken: boolean;
  status: string | null;
}

export function savedPostView(p: SavedPost): SavedPostView {
  const d = dayParts(p.day);
  return {
    id: p.id,
    title: p.title,
    text: p.text,
    ...d,
    clock: clockWords(p.time),
    taken: savedPostTaken(p),
    status: p.postStatus,
  };
}

export interface NextPostsScreen {
  brandName: string;
  /** On the no-card start: "Not now" and "Start my free month". */
  noCard: boolean;
  /** A paid plan is on: "Schedule these". */
  paid: boolean;
  posts: SavedPostView[];
  hours: { long: string; short: string };
  /** "Free for a month, then $49 a month." */
  priceLine: string;
  /** Can post (an account Waggle posts to is connected). */
  connected: boolean;
  /**
   * Onboarding fix 2: every connected account needs a photo or video (TikTok-only): the posts
   * aren't scheduled on their own; the line says what to do ("Add a video to each, then post.").
   */
  needsMedia: MediaWords | null;
  /** Where "Schedule these" sends them: "Facebook and LinkedIn" (accounts that take words). */
  scheduleOn: string;
  /** The free-month offer card (board RQuietOffer, Option A). */
  offer: {
    /** "Every Wednesday at 8 PM, starting 9 Dec". */
    schedule: string;
    platforms: OfferPlatform[];
    /** Solo's monthly price, from the plans (Staff → Plans). */
    soloUsd: number;
    /** "8 Jan": when the first charge would be if the free month started now. */
    chargeOn: string;
  };
}

export async function loadNextPostsScreen(
  db: ServiceClient,
  tenant: { id: string; organizationId: string; name: string },
): Promise<NextPostsScreen> {
  const [posts, noCard, paid, plans, accounts, bill] = await Promise.all([
    loadSavedPosts(db, tenant.id),
    orgOnFree(db, tenant.organizationId),
    orgOnPaidPlan(db, tenant.organizationId),
    loadPlans(db),
    loadConnected(db, tenant.id),
    loadBilling(db, tenant.organizationId),
  ]);
  const free = TRIAL.days === 30 ? "Free for a month" : `Free for ${TRIAL.days} days`;
  // The free days checkout would give now (a promotion or a friend's link can give more), so the
  // first charge day said here is the one checkout uses.
  const now = new Date();
  const freeDays = (await offerTrialDays(db, tenant.organizationId, bill, now)) ?? TRIAL.days;
  const zone = posts[0]?.timeZone ?? bill?.time_zone ?? "UTC";
  return {
    brandName: tenant.name,
    noCard,
    paid,
    posts: posts.map(savedPostView),
    hours: hoursWords(posts, posts[0]?.bestHours ?? false),
    priceLine: `${free}, then $${plans.solo.monthlyUsd} a month. Cancel any time.`,
    connected: firstPostDestinations(accounts, true).length > 0,
    needsMedia: addMediaWords(accounts.map((a) => a.platform)),
    scheduleOn: destinationNames(scheduleTargets(accounts, false).map((a) => a.platform)),
    offer: {
      schedule: offerSchedule(posts),
      platforms: offerPlatforms(
        accounts.map((a) => a.platform),
        NEXT_POSTS_FROM,
      ),
      soloUsd: plans.solo.monthlyUsd,
      chargeOn: dayMonthIn(firstChargeAt({ start: now, freeDays }), zone),
    },
  };
}

/**
 * The checkout page's lead (6a): "3 posts ready to schedule: Tue 8, Fri 11, Tue 15 Dec", while the
 * business has saved posts not yet out or scheduled. Null: none.
 */
export async function nextPostsSummary(
  db: ServiceClient,
  tenantId: string,
): Promise<{ count: number; days: string } | null> {
  const open = (await loadSavedPosts(db, tenantId)).filter((p) => !savedPostTaken(p));
  if (!open.length) return null;
  return { count: open.length, days: daysList(open.map((p) => p.day)) };
}

export interface WaitingPostsScreen {
  /** The first post, once it went out (or is going). */
  first: LivePost | null;
  platformName: string;
  noCard: boolean;
  /** Onboarding fix 2: TikTok-only: "Add a video to each, then post." (else null). */
  needsMedia: MediaWords | null;
  posts: (SavedPostView & { mayPost: boolean })[];
}

/** 6b "What's waiting" (Option A): the first post, then the saved posts with Post now. */
export async function loadWaitingPosts(
  db: ServiceClient,
  tenant: { id: string; organizationId: string },
): Promise<WaitingPostsScreen> {
  const [posts, noCard, accounts, { data: t }] = await Promise.all([
    loadSavedPosts(db, tenant.id),
    orgOnFree(db, tenant.organizationId),
    loadConnected(db, tenant.id),
    db.from("tenants").select("first_post_id").eq("id", tenant.id).single(),
  ]);
  const first = t?.first_post_id ? await loadLivePost(db, tenant.id, t.first_post_id) : null;
  const to = firstPostDestinations(accounts, true)[0];
  return {
    first: first && first.status !== "failed" && first.status !== "cancelled" ? first : null,
    platformName: to ? platformLabel(to.platform) : "Facebook",
    noCard,
    needsMedia: addMediaWords(accounts.map((a) => a.platform)),
    posts: posts.map((p) => ({
      ...savedPostView(p),
      mayPost: savedPostDecision({ ...p, onFree: noCard }) !== "used",
    })),
  };
}
