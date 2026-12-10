"use server";

import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { orgOnFree } from "@/features/billing";
import { getTenantFor } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";
import { suggestionAutomation, suggestionPickSchema, SUGGESTION_WORD } from "./suggestions";
import { SUGGESTIONS_DECIDED, suggestionsDecided } from "./suggestions-store";
import { automationsPaused, heldIds, holdWhilePaused } from "./holds-store";
import { wordTakenBy, wordTakenLine } from "./word-clash";

// Automations round 2 (approved 9 Dec): "Switch on N" makes each switched-on suggestion a Zernio
// comment automation on the read's account (through SocialProvider, rule 1); "Not now" only
// remembers the answer. Owner and admin only, like every automation. No-card start (decision 4):
// the suggestions show, but switching them on needs the free month.

const inputSchema = z.object({
  decision: z.enum(["on", "not_now"]),
  /** The Zernio account the read was of (re-checked as this brand's own). */
  accountId: z.string().min(1).max(100),
  picks: z.array(suggestionPickSchema).max(3),
});

export type SuggestionsResult =
  { ok: true; on: number } | { ok: false; needsTrial?: boolean; error?: string };

const UNAVAILABLE = "Some couldn't be switched on right now. Try again in a moment.";

export async function decideSuggestionsAction(input: unknown): Promise<SuggestionsResult> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Something went wrong. Reload the page." };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { ok: false, error: "Only an owner or admin can switch these on." };
  const db = getServiceClient();
  const { decision, accountId } = parsed.data;
  // One pick per kind.
  const picks = [...new Map(parsed.data.picks.map((p) => [p.kind, p])).values()];

  if (decision === "not_now" || picks.length === 0) {
    if (!(await suggestionsDecided(db, tenant.id))) {
      await writeAudit(db, {
        tenantId: tenant.id,
        action: SUGGESTIONS_DECIDED,
        actor: tenant.userId,
        details: { decision: "not_now" },
      });
    }
    revalidatePath("/setup");
    return { ok: true, on: 0 };
  }

  if (await orgOnFree(db, tenant.organizationId).catch(() => false)) {
    return { ok: false, needsTrial: true };
  }
  if (!tenant.zernioProfileId) return { ok: false, error: "Connect an account first." };
  const { data: account } = await db
    .from("social_accounts")
    .select("platform")
    .eq("tenant_id", tenant.id)
    .eq("zernio_account_id", accountId)
    .eq("status", "active")
    .maybeSingle();
  if (!account) return { ok: false, error: "That account isn't connected any more." };

  const social = getSocialProvider();
  let created = 0;
  let failed = false;
  try {
    // Tapped twice, or a retry after a failure: never a second copy of one already made.
    const existing = await social.listCommentAutomations({
      profileId: tenant.zernioProfileId,
      signal: AbortSignal.timeout(10_000),
    });
    // Decision 7 (part 3): a word another all-posts automation has is refused, before any is
    // made. The same automation made before (a second tap) isn't a clash.
    const held = await heldIds(db, tenant.id);
    for (const pick of picks) {
      const automation = suggestionAutomation(pick, accountId);
      if (!automation || (automation.trigger ?? "comment") !== "comment") continue;
      const same = existing.filter(
        (a) =>
          a.accountId === accountId &&
          !a.platformPostId &&
          a.keywords.join(",").toUpperCase() === automation.keywords.join(",").toUpperCase(),
      );
      const taken = wordTakenBy(
        { words: automation.keywords, accountId, selfIds: same.map((a) => a.id) },
        existing,
        held,
      );
      if (taken) return { ok: false, error: wordTakenLine(taken) };
    }
    // Automations paused (staging QA, 10 Dec): made off and held, they come on with the rest.
    const paused = await automationsPaused(db, tenant.id);
    for (const pick of picks) {
      const automation = suggestionAutomation(pick, accountId);
      if (!automation) continue;
      if (automation.trigger === "story_mention" && account.platform !== "instagram") continue;
      const same = existing.some(
        (a) =>
          a.accountId === accountId &&
          a.trigger === (automation.trigger ?? "comment") &&
          !a.platformPostId &&
          a.keywords.join(",").toUpperCase() === automation.keywords.join(",").toUpperCase(),
      );
      if (same) {
        created += 1;
        continue;
      }
      try {
        const { id } = await social.createCommentAutomation({
          profileId: tenant.zernioProfileId,
          automation,
          isActive: !paused,
          signal: AbortSignal.timeout(15_000),
        });
        created += 1;
        await writeAudit(db, {
          tenantId: tenant.id,
          action: "automation_created",
          actor: tenant.userId,
          details: { kind: `suggested_${pick.kind}`, automationId: id, active: !paused },
        });
        if (paused) {
          await holdWhilePaused(db, {
            tenantId: tenant.id,
            item: { kind: "comment", id },
            actor: tenant.userId,
          });
        }
      } catch (error) {
        failed = true;
        Sentry.captureException(error, {
          extra: { tenantId: tenant.id, step: `suggestion:${pick.kind}` },
        });
      }
    }
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "suggestions_list" } });
    return { ok: false, error: UNAVAILABLE };
  }
  if (failed) {
    revalidatePath("/teach/automations", "layout");
    return { ok: false, error: UNAVAILABLE };
  }

  // The giveaway waits for the next post: the composer opens with its word switched on.
  const giveaway = picks.find((p) => p.kind === "giveaway");
  const nextPost = giveaway ? { word: SUGGESTION_WORD.giveaway, message: giveaway.message } : null;
  await writeAudit(db, {
    tenantId: tenant.id,
    action: SUGGESTIONS_DECIDED,
    actor: tenant.userId,
    details: {
      decision: "on",
      kinds: picks.map((p) => p.kind),
      ...(nextPost ? { nextPostWord: nextPost } : {}),
    },
  });
  revalidatePath("/setup");
  revalidatePath("/teach/automations", "layout");
  return { ok: true, on: created + (nextPost ? 1 : 0) };
}
