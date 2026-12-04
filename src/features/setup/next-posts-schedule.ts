import "server-only";
import * as Sentry from "@sentry/nextjs";
import { orgOnPaidPlan } from "@/features/billing";
import { createPost, type PostDeps } from "@/features/publishing";
import { writeAudit } from "@/lib/audit";
import { loadConnected } from "./first-post-data";
import { scheduleDecision, scheduleTargets, weekdayOf } from "./next-posts";
import { loadSavedPosts } from "./next-posts-data";
import { moveForward } from "./next-posts-plan";

// Quiet accounts, part 3: on payment the 3 saved posts are scheduled at their times, through the
// posting layer (createPost with scheduledFor → SocialProvider, rule 1), once each. Each post is
// claimed on its row before it's sent (only while unclaimed), so the success page and the jobs
// route can both run this and a post is never scheduled twice; given back only when the posting
// layer clearly refused it. Paid is read from the stored bill (what Stripe's stored event, or the
// checkout's return, wrote): this never runs from the webhook route (rule 3).

export interface ScheduleSummary {
  outcome: "not_paid" | "no_account" | "ran";
  scheduled: number;
  failed: number;
}

export async function scheduleSavedPosts(
  deps: PostDeps,
  input: { tenantId: string; organizationId: string; actor: string; now?: Date },
): Promise<ScheduleSummary> {
  const { db } = deps;
  const now = input.now ?? new Date();
  const none = { scheduled: 0, failed: 0 };
  if (!(await orgOnPaidPlan(db, input.organizationId))) return { outcome: "not_paid", ...none };
  const [posts, accounts] = await Promise.all([
    loadSavedPosts(db, input.tenantId),
    loadConnected(db, input.tenantId),
  ]);
  const todo = posts.filter((p) => scheduleDecision({ ...p, paid: true }) === "schedule");
  if (!todo.length) return { outcome: "ran", ...none };
  // The saved posts are words: Instagram needs a photo, so they go to Facebook.
  const targets = scheduleTargets(accounts, false);
  if (!targets.length) return { outcome: "no_account", ...none };

  const times = moveForward({
    times: todo.map((p) => ({ day: p.day, time: p.time })),
    now,
    timeZone: todo[0].timeZone,
    goodDays: [...new Set(posts.map((p) => weekdayOf(p.day)))],
  });
  let scheduled = 0;
  let failed = 0;
  for (const [i, post] of todo.entries()) {
    const when = times[i];
    const stamp = now.toISOString();
    const claim = db
      .from("setup_post_ideas")
      .update({ claimed_at: stamp, claim: "schedule" })
      .eq("id", post.id)
      .eq("tenant_id", input.tenantId);
    const { data: claimed } = await (
      post.claimedAt ? claim.eq("claimed_at", post.claimedAt) : claim.is("claimed_at", null)
    ).select("id");
    if (!claimed?.length) continue;
    const giveBack = () =>
      db
        .from("setup_post_ideas")
        .update({ claimed_at: post.claimedAt, claim: post.claimedAt ? post.claim : null })
        .eq("id", post.id)
        .eq("claimed_at", stamp);
    try {
      const result = await createPost(deps, {
        tenantId: input.tenantId,
        userId: input.actor,
        content: post.text,
        accountIds: targets.map((t) => t.id),
        scheduledFor: when.at,
        via: { setup: "next_posts" },
        now,
      });
      if (!result.ok) {
        await giveBack();
        failed += 1;
        await writeAudit(db, {
          tenantId: input.tenantId,
          action: "next_post_schedule_failed",
          actor: input.actor,
          details: { ideaId: post.id, error: result.error },
        });
        continue;
      }
      await db
        .from("setup_post_ideas")
        .update({
          post_id: result.postId,
          ...(when.moved
            ? { plan_day: when.day, plan_time: when.time, planned_for: when.at.toISOString() }
            : {}),
        })
        .eq("id", post.id);
      if (result.outcome === "failed") failed += 1;
      else scheduled += 1;
      await writeAudit(db, {
        tenantId: input.tenantId,
        action: "next_post_scheduled",
        actor: input.actor,
        details: {
          ideaId: post.id,
          postId: result.postId,
          moved: when.moved,
          outcome: result.outcome,
          platforms: targets.map((t) => t.platform),
        },
      });
    } catch (err) {
      // Unclear whether it reached the platform: it stays claimed (never twice, rule 7).
      failed += 1;
      Sentry.captureException(err, {
        extra: { tenantId: input.tenantId, step: "next_posts_schedule" },
      });
    }
  }
  return { outcome: "ran", scheduled, failed };
}

/** Wanted posts older than this aren't scheduled by the jobs route any more (the owner never paid). */
const WANTED_FOR_MS = 45 * 24 * 60 * 60_000;

/**
 * The jobs route: businesses whose owner tapped "Start my free month" from their saved posts, once
 * the stored plan is paid (the webhook stored it, or the owner closed the page before the success
 * page did it). A few businesses per run.
 */
export async function scheduleWantedPosts(
  deps: PostDeps & { shouldContinue: () => boolean },
  now: Date = new Date(),
): Promise<{ businesses: number; scheduled: number; failed: number }> {
  const { db } = deps;
  const { data } = await db
    .from("setup_post_ideas")
    .select("tenant_id")
    .not("schedule_wanted_at", "is", null)
    .is("claimed_at", null)
    .gte("schedule_wanted_at", new Date(now.getTime() - WANTED_FOR_MS).toISOString())
    .order("schedule_wanted_at")
    .limit(60);
  const tenantIds = [...new Set((data ?? []).map((r) => r.tenant_id))].slice(0, 20);
  const out = { businesses: 0, scheduled: 0, failed: 0 };
  if (!tenantIds.length) return out;
  const { data: tenants } = await db
    .from("tenants")
    .select("id, organization_id")
    .in("id", tenantIds);
  for (const t of tenants ?? []) {
    if (!deps.shouldContinue()) break;
    if (!t.organization_id) continue;
    const r = await scheduleSavedPosts(deps, {
      tenantId: t.id,
      organizationId: t.organization_id,
      actor: "system",
      now,
    }).catch((e: unknown) => {
      Sentry.captureException(e, { extra: { tenantId: t.id, step: "next_posts_job" } });
      return null;
    });
    if (r?.outcome !== "ran") continue;
    out.businesses += 1;
    out.scheduled += r.scheduled;
    out.failed += r.failed;
  }
  return out;
}
