"use server";

import * as Sentry from "@sentry/nextjs";
import { redirect } from "next/navigation";
import { NEXT_POSTS_FROM, orgOnFree } from "@/features/billing";
import { loadCatchUpProgress } from "@/features/catch-up";
import {
  createPost,
  fromWallClock,
  isUploadedImageUrl,
  isUploadedVideoUrl,
  POST_TEXT_MAX,
} from "@/features/publishing";
import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { mobileContext } from "@/lib/mobile/context";
import { getLlmClientOrNull } from "@/lib/llm";
import { getSocialProvider, resolveSocialProviderMode } from "@/lib/social";
import { platformLabel } from "@/lib/social/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { savedPostIdSchema, savedPostSchema } from "./action-inputs";
import { CONSENT_NEEDED, firstPostDestinations, mediaProblem, needsConsentFor } from "./first-post";
import { loadBusinessFacts, loadConnected, loadLivePost, type LivePost } from "./first-post-data";
import { hoursWords, NEXT_POSTS, SAVED_POST_USED, savedPostDecision } from "./next-posts";
import {
  loadSavedPosts,
  planForTenant,
  savedPostView,
  type SavedPost,
  type SavedPostView,
} from "./next-posts-data";
import { offerSchedule } from "./next-posts-offer";
import { oftenFromPosts } from "./next-posts-plan";
import { nextPlatform } from "./dms-path";
import { engagementCheckoutHref } from "./engagement-plan-view";
import { loadMorePlaces } from "./missed-data";
import { writeNextPosts, type NextPostsRunResult } from "./next-posts-run";
import { scheduleSavedPosts } from "./next-posts-schedule";
import { parseReadAnswers, wantTag } from "./quiet-path";

// Quiet accounts, part 3 (board approved 4 Dec): step 5's 3 posts, "Start my free month" from
// them, scheduling them on a paid plan, and posting a saved post by hand (6b, Option A). Only
// with QUIET_PATH_ENABLED on. Every action checks the role first, writes with the service role
// after it and audits what the owner did (rule 11): ids and counts, never the text (rule 10).
// Posts go through the posting layer (createPost → SocialProvider), never to Zernio (rule 1).

async function tenantFor(ability: "posts.write" | "billing.view") {
  if (!quietPathEnabled()) return null;
  return getTenantFor(ability);
}

// --- Step 5: Worker Bee writes the 3 posts ------------------------------------------------------------

export type NextPostsState =
  | {
      ok: true;
      posts: SavedPostView[];
      hours: { long: string; short: string };
      /** The offer's schedule line ("Every Wednesday at 8 PM, starting 9 Dec"). */
      schedule: string;
    }
  | { ok: false; error: string };

const shown = (saved: SavedPost[]): NextPostsState => ({
  ok: true,
  posts: saved.map(savedPostView),
  hours: hoursWords(saved, saved[0]?.bestHours ?? false),
  schedule: offerSchedule(saved),
});

const WRITE_ERRORS: Record<Exclude<NextPostsRunResult, { ok: true }>["reason"], string> = {
  ai_cap_reached:
    "This month’s AI allowance is used up, so Worker Bee can’t write your posts. It’s back next month, or with more AI in Your plan.",
  hourly_limit: "That’s a lot of tries this hour. Try again in a little while.",
  not_set_up: "Worker Bee can’t write posts right now. Try again later.",
  invented:
    "Worker Bee’s try mentioned a price or offer you didn’t give, so it was dropped. Try again.",
  failed: "Worker Bee couldn’t write them just now. Try again.",
};

/** The same without "more AI": the phone app sells nothing. */
const AI_USED_UP_IN_APP =
  "This month’s AI allowance is used up, so Worker Bee can’t write your posts. It’s back next month.";

/**
 * The 3 posts: the saved ones when there are any (no new AI call); else Worker Bee writes them in
 * one call (under the AI cap) from the business facts, the tag and who they want to reach, and
 * they're saved with their days and times.
 */
export async function writeNextPostsAction(): Promise<NextPostsState> {
  const tenant = await tenantFor("posts.write");
  if (!tenant) return { ok: false, error: NOT_ALLOWED };
  const db = getServiceClient();
  const saved = await loadSavedPosts(db, tenant.id);
  if (saved.length) return shown(saved);

  const now = new Date();
  const [{ businessName, facts }, { data: t }, timeZone, progress] = await Promise.all([
    loadBusinessFacts(db, tenant.id),
    db.from("tenants").select("read_answers").eq("id", tenant.id).single(),
    viewerTimeZone(),
    loadCatchUpProgress(db, tenant.id, now).catch(() => null),
  ]);
  const answers = parseReadAnswers(t?.read_answers);
  // Combined onboarding (5 Dec, decision 4): the spacing comes from the read's posting history
  // (an answer saved before the questions went still counts when the read has none); the ideas
  // from the business facts, the kind of business first among them.
  const often = oftenFromPosts(progress?.postsFound) ?? answers.often?.value ?? null;
  const { tag } = wantTag(answers, { postsFound: null, messagesFound: 0, followers: null });
  const result = await writeNextPosts(
    { db, llm: getLlmClientOrNull() },
    {
      tenantId: tenant.id,
      actor: tenant.userId,
      businessName,
      tag,
      reach: answers.reach?.value ?? null,
      facts,
      maxLength: POST_TEXT_MAX,
    },
  );
  if (!result.ok) {
    const capped = result.reason === "ai_cap_reached" && mobileContext();
    return { ok: false, error: capped ? AI_USED_UP_IN_APP : WRITE_ERRORS[result.reason] };
  }
  const plan = await planForTenant(db, tenant.id, {
    timeZone,
    often,
    now,
  });
  const rows = result.posts.slice(0, NEXT_POSTS).map((p, i) => {
    const when = plan.times[i];
    return {
      tenant_id: tenant.id,
      position: i + 1,
      title: p.title,
      content: p.text,
      plan_day: when.day,
      plan_time: when.time,
      time_zone: timeZone,
      planned_for: fromWallClock(when.day, when.time, timeZone).toISOString(),
      best_hours: plan.best,
    };
  });
  // Two tabs at once: the first set saved wins (one set per business).
  const { error } = await db
    .from("setup_post_ideas")
    .upsert(rows, { onConflict: "tenant_id,position", ignoreDuplicates: true });
  if (error) return { ok: false, error: "Couldn’t save your posts. Try again." };
  await writeAudit(db, {
    tenantId: tenant.id,
    action: "next_posts_saved",
    actor: tenant.userId,
    details: { count: rows.length, bestHours: plan.best, often },
  });
  return shown(await loadSavedPosts(db, tenant.id));
}

// --- 6a: Start my free month ----------------------------------------------------------------------------

/**
 * "Start my free month" (step 5, What's waiting): the saved posts are wanted on a schedule (the jobs
 * route schedules them once the plan is paid, should the owner close the page before the success
 * page does), then the plan page with the posting heading.
 */
export async function startFreeMonthForPosts(): Promise<void> {
  await markPostsWanted();
  redirect(`/connect-more?from=${NEXT_POSTS_FROM}`);
}

/**
 * Combined onboarding, part 3: "Try it free for a month" on Q1a and Q7A goes straight to the card
 * (Q8, our checkout page in Walter's words); the saved posts are wanted on a schedule first.
 */
export async function startFreeMonthCheckout(): Promise<void> {
  const tenant = await markPostsWanted();
  let connect: string | null = null;
  if (tenant) {
    const places = await loadMorePlaces(getServiceClient(), tenant.id).catch(() => null);
    connect = places
      ? nextPlatform(
          places.connected,
          places.more.map((m) => m.platform),
        )
      : null;
  }
  redirect(engagementCheckoutHref(connect));
}

/** The saved posts not out yet are wanted on a schedule once the plan is paid (audited). */
async function markPostsWanted() {
  const tenant = await tenantFor("billing.view");
  if (!tenant) return null;
  const db = getServiceClient();
  const { data } = await db
    .from("setup_post_ideas")
    .update({ schedule_wanted_at: new Date().toISOString() })
    .eq("tenant_id", tenant.id)
    .is("claimed_at", null)
    .is("schedule_wanted_at", null)
    .select("id");
  await writeAudit(db, {
    tenantId: tenant.id,
    action: "next_posts_wanted",
    actor: tenant.userId,
    details: { count: data?.length ?? 0 },
  });
  return tenant;
}

/** "Schedule these" on a paid plan: scheduled now, then the list of when each goes out. */
export async function scheduleNextPostsNow(): Promise<{ error?: string }> {
  const tenant = await tenantFor("posts.write");
  if (!tenant) return { error: NOT_ALLOWED };
  const r = await scheduleSavedPosts(
    { db: getServiceClient(), social: getSocialProvider },
    { tenantId: tenant.id, organizationId: tenant.organizationId, actor: tenant.userId },
  );
  if (r.outcome === "not_paid") {
    // The phone app sells nothing.
    return {
      error: mobileContext()
        ? "These can't be scheduled. Post them one at a time."
        : "Start your free month to schedule them.",
    };
  }
  if (r.outcome === "no_account") {
    return { error: "These need a photo or video each. Add one, then post them one at a time." };
  }
  redirect("/setup/scheduled");
}

// --- 6b: a saved post, by hand ---------------------------------------------------------------------------

export type SavedPostNowState =
  | { ok: true; post: LivePost }
  /** `plan`: this saved post went out already; the plan page is the way on. */
  | { ok: false; error: string; plan?: boolean };

const TRY_AGAIN = "The post couldn’t go out. Try again.";

/**
 * Post now on a saved post: at once, to the platform they connected (on a plan, every account the
 * first post goes to; onboarding fix 2: TikTok with a video, LinkedIn with words), through the normal posting path. Without a card each saved post is free
 * once: claimed on its row before sending (only while unclaimed, so two taps can't both send) and
 * given back when it clearly didn't go out. Nothing else becomes free.
 */
export async function postSavedPost(input: unknown): Promise<SavedPostNowState> {
  const parsed = savedPostSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Write the post first." };
  const tenant = await tenantFor("posts.write");
  if (!tenant) return { ok: false, error: NOT_ALLOWED };
  const db = getServiceClient();
  const { id, text, media, consent } = parsed.data;

  if (media) {
    const mock = resolveSocialProviderMode(process.env) === "mock";
    const opts = { mock, appUrl: process.env.APP_URL };
    const ours =
      media.type === "video"
        ? isUploadedVideoUrl(media.url, opts)
        : isUploadedImageUrl(media.url, opts);
    if (!ours) return { ok: false, error: "Add the photo or video again." };
  }

  const [saved, accounts, noCard] = await Promise.all([
    loadSavedPosts(db, tenant.id),
    loadConnected(db, tenant.id),
    orgOnFree(db, tenant.organizationId),
  ]);
  const post = saved.find((p) => p.id === id);
  if (!post) return { ok: false, error: "That post isn’t saved any more." };
  const destinations = firstPostDestinations(accounts, noCard);
  if (!destinations.length) return { ok: false, error: "Connect an account first." };
  const platforms = destinations.map((d) => d.platform);
  // Onboarding fix 2: TikTok needs a video, Instagram a photo or video; words alone elsewhere.
  const mediaLine = mediaProblem(platforms, media);
  if (mediaLine) return { ok: false, error: mediaLine };
  if (needsConsentFor(platforms) && !consent) return { ok: false, error: CONSENT_NEEDED };
  const refuse = async (reason: string) => {
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "next_post_refused",
      actor: tenant.userId,
      details: { ideaId: id, reason },
    });
    return { ok: false as const, error: SAVED_POST_USED, plan: true };
  };
  const decision = savedPostDecision({ ...post, onFree: noCard });
  if (decision === "used") return refuse("already_out");

  // Claimed only while it's as we read it: a second tap (or tab, or the schedule) finds it taken.
  const stamp = new Date().toISOString();
  const claim = db
    .from("setup_post_ideas")
    .update({ claimed_at: stamp, claim: "post_now" })
    .eq("id", id)
    .eq("tenant_id", tenant.id);
  const { data: claimed } = await (
    post.claimedAt ? claim.eq("claimed_at", post.claimedAt) : claim.is("claimed_at", null)
  ).select("id");
  if (!claimed?.length) return refuse("claim_taken");
  const giveBack = () =>
    db
      .from("setup_post_ideas")
      .update({ claimed_at: post.claimedAt, claim: post.claimedAt ? post.claim : null })
      .eq("id", id)
      .eq("claimed_at", stamp);

  try {
    const result = await createPost(
      { db, social: getSocialProvider },
      {
        tenantId: tenant.id,
        userId: tenant.userId,
        content: text,
        accountIds: destinations.map((d) => d.id),
        scheduledFor: null,
        tiktokConsent: consent === true,
        media: media
          ? [
              {
                url: media.url,
                type: media.type,
                seconds: media.seconds ?? null,
                width: media.width ?? null,
                height: media.height ?? null,
              },
            ]
          : [],
        via: { setup: "next_posts" },
      },
    );
    if (!result.ok) {
      await giveBack();
      const platform = platformLabel(destinations[0].platform);
      const error =
        result.error === "not_accepted"
          ? (result.problems[0]?.message ?? TRY_AGAIN)
          : result.error === "account_disconnected"
            ? `Your ${platform} account is disconnected. Reconnect it, then try again.`
            : result.error === "consent_required"
              ? CONSENT_NEEDED
              : TRY_AGAIN;
      return { ok: false, error };
    }
    await db.from("setup_post_ideas").update({ post_id: result.postId }).eq("id", id);
    if (result.outcome === "failed") return { ok: false, error: result.error ?? TRY_AGAIN };
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "next_post_published",
      actor: tenant.userId,
      details: {
        ideaId: id,
        postId: result.postId,
        free: decision === "free",
        platforms: destinations.map((d) => d.platform),
        photo: media?.type === "image",
        video: media?.type === "video",
        outcome: result.outcome,
      },
    });
    const live = await loadLivePost(db, tenant.id, result.postId);
    return live ? { ok: true, post: live } : { ok: false, error: TRY_AGAIN };
  } catch (err) {
    // Unclear whether it went out: it stays claimed (never sent twice, rule 7).
    Sentry.captureException(err, { extra: { tenantId: tenant.id, step: "next_post_send" } });
    return { ok: false, error: "Something went wrong. Reload the page to see if it went out." };
  }
}

/** The live step asks now and then: the saved post's status and its link once known. */
export async function savedPostStatus(input: unknown): Promise<{ post: LivePost | null }> {
  const parsed = savedPostIdSchema.safeParse(input);
  const tenant = parsed.success ? await tenantFor("posts.write") : null;
  if (!tenant || !parsed.success) return { post: null };
  const db = getServiceClient();
  const { data } = await db
    .from("setup_post_ideas")
    .select("post_id")
    .eq("id", parsed.data.id)
    .eq("tenant_id", tenant.id)
    .maybeSingle();
  return { post: data?.post_id ? await loadLivePost(db, tenant.id, data.post_id) : null };
}
