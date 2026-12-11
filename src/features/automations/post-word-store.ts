import "server-only";
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { SocialProviderError, type SocialProvider } from "@/lib/social/types";
import type { Json } from "@/lib/supabase/database.types";
import type { ServiceClient } from "@/lib/supabase/service";
import { holdWhilePaused } from "./holds-store";
import { POST_WORD_PLATFORMS, postWordAutomation } from "./post-word";

// Automations round 2, part C (approved 9 Dec): a post's own word ("Comment SPECIAL to get the
// details by DM") becomes a Zernio comment automation for that post only (`platformPostId`) once
// the post is live and Zernio told us its platform post id (post.published webhook, stored in
// posts.platform_results). The webhook only stores (rule 3); this job step makes the automation,
// through SocialProvider (rule 1). The automation's id is kept on the post
// (platform_options[platform].commentDm.armed[zernioAccountId]), so each is made once.

/** Posts published longer ago than this are left alone (a failed one isn't retried forever). */
const ARM_WINDOW_MS = 2 * 24 * 60 * 60 * 1000;
const BATCH = 50;
/** Marks an account whose automation Zernio refused: never tried again. */
export const ARM_FAILED = "failed";

const commentDmSchema = z.object({
  word: z.string().min(1).max(30),
  message: z.string().min(1).max(900),
  armed: z.record(z.string(), z.string()).optional(),
});
const resultSchema = z.object({
  platform: z.string(),
  accountId: z.string().nullish(),
  status: z.string(),
  platformPostId: z.string().nullish(),
});

export interface ArmTarget {
  platform: string;
  accountId: string;
  platformPostId: string;
  word: string;
  message: string;
}

/**
 * Pure: the accounts of a live post whose word still needs its automation: Instagram or Facebook,
 * published there with a platform post id, and not made (or refused) yet.
 */
export function armTargets(platformOptions: unknown, platformResults: unknown): ArmTarget[] {
  const options = (platformOptions ?? {}) as Record<string, unknown>;
  const results = Array.isArray(platformResults) ? platformResults : [];
  const out: ArmTarget[] = [];
  for (const raw of results) {
    const r = resultSchema.safeParse(raw);
    if (!r.success || !POST_WORD_PLATFORMS.has(r.data.platform)) continue;
    if (r.data.status !== "published" || !r.data.accountId || !r.data.platformPostId) continue;
    const word = commentDmSchema.safeParse(
      (options[r.data.platform] as { commentDm?: unknown } | undefined)?.commentDm,
    );
    if (!word.success || word.data.armed?.[r.data.accountId]) continue;
    out.push({
      platform: r.data.platform,
      accountId: r.data.accountId,
      platformPostId: r.data.platformPostId,
      word: word.data.word,
      message: word.data.message,
    });
  }
  return out;
}

/** Pure: the post's options with one account's automation (or "failed") recorded. */
export function withArmed(
  platformOptions: unknown,
  platform: string,
  accountId: string,
  value: string,
): Record<string, unknown> {
  const options = { ...((platformOptions ?? {}) as Record<string, unknown>) };
  const o = { ...((options[platform] ?? {}) as Record<string, unknown>) };
  const dm = { ...((o.commentDm ?? {}) as Record<string, unknown>) };
  dm.armed = { ...((dm.armed ?? {}) as Record<string, string>), [accountId]: value };
  o.commentDm = dm;
  options[platform] = o;
  return options;
}

/** The jobs route: make the automations of posts that just went live. Returns how many. */
export async function armPostWords(deps: {
  db: ServiceClient;
  social: () => SocialProvider;
  now?: Date;
  shouldContinue?: () => boolean;
}): Promise<{ armed: number; failed: number }> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  const { data: posts, error } = await db
    .from("posts")
    .select("id, tenant_id, content, platform_options, platform_results")
    .in("status", ["published", "partial"])
    .gte("published_at", new Date(now.getTime() - ARM_WINDOW_MS).toISOString())
    .order("published_at", { ascending: false })
    .limit(BATCH * 4);
  if (error) throw new Error(`posts to arm lookup failed: ${error.message}`);
  let armed = 0;
  let failed = 0;
  for (const post of posts ?? []) {
    if (deps.shouldContinue && !deps.shouldContinue()) break;
    const targets = armTargets(post.platform_options, post.platform_results);
    if (!targets.length) continue;
    const { data: tenant } = await db
      .from("tenants")
      .select("zernio_profile_id, automations_paused")
      .eq("id", post.tenant_id)
      .single();
    const profileId = tenant?.zernio_profile_id;
    // Automations paused (staging QA, 10 Dec): armed off and held, on with the rest.
    const paused = !!tenant?.automations_paused;
    if (!profileId) continue;
    const social = deps.social();
    let options: unknown = post.platform_options;
    for (const t of targets) {
      let value: string | null = null;
      let madeNow = false;
      try {
        // Two job runs at once, or a run cut short after Zernio made it: reuse the one made.
        const existing = await social.listCommentAutomations({
          profileId,
          signal: AbortSignal.timeout(10_000),
        });
        const made = existing.find(
          (a) => a.accountId === t.accountId && a.platformPostId === t.platformPostId,
        );
        madeNow = !made;
        value =
          made?.id ??
          (
            await social.createCommentAutomation({
              profileId,
              automation: postWordAutomation({
                word: { word: t.word, message: t.message },
                accountId: t.accountId,
                platformPostId: t.platformPostId,
                caption: post.content,
              }),
              isActive: !paused,
              signal: AbortSignal.timeout(15_000),
            })
          ).id;
        if (paused && madeNow) {
          await holdWhilePaused(db, {
            tenantId: post.tenant_id,
            item: { kind: "comment", id: value },
            actor: "system",
          });
        }
        armed += 1;
      } catch (err) {
        Sentry.captureException(err, {
          extra: { tenantId: post.tenant_id, postId: post.id, step: "arm_post_word" },
        });
        // Zernio refused it (a 4xx, e.g. the post isn't synced yet past the window): once only.
        // A timeout or 5xx is tried again on the next run.
        const status = err instanceof SocialProviderError ? (err.details.status ?? null) : null;
        if (status && status >= 400 && status < 500) {
          value = ARM_FAILED;
          failed += 1;
        }
      }
      if (!value) continue;
      options = withArmed(options, t.platform, t.accountId, value);
      const { error: saveError } = await db
        .from("posts")
        .update({ platform_options: options as Json })
        .eq("id", post.id);
      if (saveError) throw new Error(`posts armed save failed: ${saveError.message}`);
      await writeAudit(db, {
        tenantId: post.tenant_id,
        action: value === ARM_FAILED ? "automation_create_failed" : "automation_created",
        actor: "system",
        details: {
          kind: "post_word",
          postId: post.id,
          platform: t.platform,
          ...(value === ARM_FAILED ? {} : { automationId: value }),
        },
      });
    }
  }
  return { armed, failed };
}
