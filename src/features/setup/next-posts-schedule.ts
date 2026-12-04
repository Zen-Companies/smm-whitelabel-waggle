import "server-only";
import * as Sentry from "@sentry/nextjs";
import { isPaidPlanId, loadBilling, orgOnPaidPlan, PLANS } from "@/features/billing";
import { createPost, type PostDeps } from "@/features/publishing";
import { writeAudit } from "@/lib/audit";
import { loadConnected } from "./first-post-data";
import {
  afterScheduleRun,
  ownerCancelled,
  paidForScheduling,
  scheduleDecision,
  scheduleTargets,
  weekdayOf,
  type ScheduleSkipReason,
} from "./next-posts";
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

const PAID_PLAN_IDS: readonly string[] = Object.keys(PLANS).filter(isPaidPlanId);

/**
 * Marks these unclaimed (or given back) saved posts skipped with a reason, once, and audits it:
 * the jobs route never looks at them again (onboarding fix 5). Returns the ids marked.
 */
async function markSkipped(
  db: PostDeps["db"],
  input: { tenantId: string; reason: ScheduleSkipReason; actor: string; ids?: readonly string[] },
  now: Date,
): Promise<string[]> {
  let q = db
    .from("setup_post_ideas")
    .update({ schedule_skipped_at: now.toISOString(), schedule_skip_reason: input.reason })
    .eq("tenant_id", input.tenantId)
    .is("schedule_skipped_at", null);
  q = input.ids ? q.in("id", [...input.ids]) : q.is("claimed_at", null);
  const { data, error } = await q.select("id");
  if (error) throw new Error(`next posts: marking skipped failed: ${error.message}`);
  const ids = (data ?? []).map((r) => r.id);
  if (ids.length) {
    await writeAudit(db, {
      tenantId: input.tenantId,
      action: "next_posts_schedule_skipped",
      actor: input.actor,
      details: { reason: input.reason, ideaIds: ids },
    });
  }
  return ids;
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
  // A post the owner cancelled in Posts stays cancelled (fix 5): marked once, never rescheduled.
  const cancelled = posts.filter(ownerCancelled).map((p) => p.id);
  if (cancelled.length) {
    await markSkipped(
      db,
      { tenantId: input.tenantId, reason: "cancelled", actor: input.actor, ids: cancelled },
      now,
    );
  }
  const todo = posts.filter((p) => scheduleDecision({ ...p, paid: true }) === "schedule");
  if (!todo.length) return { outcome: "ran", ...none };
  // The saved posts are words: they go where words alone may go (Facebook, LinkedIn…), never to
  // Instagram or TikTok, which need a photo or video (onboarding fix 2). TikTok-only: no_account.
  const targets = scheduleTargets(accounts, false, Math.max(...todo.map((p) => p.text.length)));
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
        // Refused by the posting layer: the jobs route doesn't retry it every minute (fix 5).
        await markSkipped(
          db,
          { tenantId: input.tenantId, reason: "refused", actor: input.actor, ids: [post.id] },
          now,
        );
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

/** Saved posts older than this aren't scheduled by the jobs route (written long ago). */
const DUE_FOR_MS = 45 * 24 * 60 * 60_000;

/** Businesses the jobs route looks at per run. */
const DUE_PER_RUN = 20;

/**
 * The jobs route (onboarding fix 5): the saved posts are scheduled however the owner paid (the
 * plan page, the menu, a HighLevel link, a promotion, or "Start my free month"), once the stored
 * plan is paid, should nobody have done it on the success page. Only businesses on a live paid
 * plan, newest saved posts first (next_posts_due); each business's unclaimed posts are marked
 * wanted, then scheduled (claimed per post, never twice). One that can't be scheduled (no
 * account that takes words alone: Instagram-only, TikTok-only) is marked skipped with the reason, so it never
 * holds the queue. Every decision is audited (ids only).
 */
export async function scheduleWantedPosts(
  deps: PostDeps & {
    shouldContinue: () => boolean;
    /** Tests: only these businesses. */
    onlyTenants?: readonly string[];
  },
  now: Date = new Date(),
): Promise<{ businesses: number; scheduled: number; failed: number; skipped: number }> {
  const { db } = deps;
  const out = { businesses: 0, scheduled: 0, failed: 0, skipped: 0 };
  const { data: due, error } = await db.rpc("next_posts_due", {
    p_since: new Date(now.getTime() - DUE_FOR_MS).toISOString(),
    p_limit: DUE_PER_RUN,
  });
  if (error) throw new Error(`next posts: reading due businesses failed: ${error.message}`);
  for (const t of due ?? []) {
    if (!deps.shouldContinue()) break;
    if (deps.onlyTenants && !deps.onlyTenants.includes(t.tenant_id)) continue;
    try {
      // The same check in code as in the query (a bill can change between the two).
      const paid = paidForScheduling(await loadBilling(db, t.organization_id), PAID_PLAN_IDS);
      if (paid !== "paid") continue;
      const { data: wanted, error: wantErr } = await db
        .from("setup_post_ideas")
        .update({ schedule_wanted_at: now.toISOString() })
        .eq("tenant_id", t.tenant_id)
        .is("claimed_at", null)
        .is("schedule_skipped_at", null)
        .is("schedule_wanted_at", null)
        .select("id");
      if (wantErr) throw new Error(`next posts: marking wanted failed: ${wantErr.message}`);
      if (wanted?.length) {
        await writeAudit(db, {
          tenantId: t.tenant_id,
          action: "next_posts_wanted",
          actor: "system",
          details: { count: wanted.length, ideaIds: wanted.map((w) => w.id), reason: "paid" },
        });
      }
      const r = await scheduleSavedPosts(deps, {
        tenantId: t.tenant_id,
        organizationId: t.organization_id,
        actor: "system",
        now,
      });
      const next = afterScheduleRun(r.outcome);
      if (next.action === "skip") {
        const ids = await markSkipped(
          db,
          { tenantId: t.tenant_id, reason: next.reason, actor: "system" },
          now,
        );
        if (ids.length) out.skipped += 1;
        continue;
      }
      if (r.outcome !== "ran") continue;
      out.businesses += 1;
      out.scheduled += r.scheduled;
      out.failed += r.failed;
    } catch (e) {
      Sentry.captureException(e, { extra: { tenantId: t.tenant_id, step: "next_posts_job" } });
    }
  }
  return out;
}
