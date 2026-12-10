import "server-only";
import * as Sentry from "@sentry/nextjs";
import { writeAudit } from "@/lib/audit";
import { pictureUrl } from "@/lib/pictures";
import { getSocialProvider } from "@/lib/social";
import type { SocialProvider } from "@/lib/social/types";
import type { ServiceClient } from "@/lib/supabase/service";
import { LINK_FACTS } from "./chat";
import { loadLinkFacts } from "./chat-store";
import {
  factChanges,
  factValue,
  HELD_FACTS,
  rewritten,
  usesFact,
  type FactSnapshot,
} from "./fact-sync";
import { holdAutomations, liftHolds, loadHolds, loadSwitchables } from "./holds-store";

// Decision 13 (10 Dec): Business info changes reach the automations that send them, at once.
// Called by Business info's actions (and the chat's "Saved to Business info") around a change:
// `factsBefore` first, then `afterFactsChanged`. Zernio is only called when a fact an automation
// can send changed, or one that was removed is back. A failure never fails the owner's save.

/** The facts automations can send, as Business info has them now. */
export async function factSnapshot(db: ServiceClient, tenantId: string): Promise<FactSnapshot> {
  const [links, { data: tenant }] = await Promise.all([
    loadLinkFacts(db, tenantId),
    db.from("tenants").select("menu_photo_path").eq("id", tenantId).maybeSingle(),
  ]);
  const out: FactSnapshot = { links: {}, menuPhoto: pictureUrl(tenant?.menu_photo_path) };
  for (const f of LINK_FACTS) if (links[f]) out.links[f] = links[f]!.value;
  return out;
}

/** Before a Business info change (null when it can't be read: then nothing is synced). */
export async function factsBefore(
  db: ServiceClient,
  tenantId: string,
): Promise<FactSnapshot | null> {
  return factSnapshot(db, tenantId).catch(() => null);
}

/** After it: every automation using a changed fact follows (never throws). */
export async function afterFactsChanged(
  db: ServiceClient,
  tenant: { id: string; zernioProfileId: string | null; userId: string },
  before: FactSnapshot | null,
  social: SocialProvider = getSocialProvider(),
): Promise<{ updated: number; held: number; restored: number; failed: number }> {
  const none = { updated: 0, held: 0, restored: 0, failed: 0 };
  if (!before || !tenant.zernioProfileId) return none;
  try {
    const after = await factSnapshot(db, tenant.id);
    return await syncFactChanges(
      { db, social },
      { tenantId: tenant.id, profileId: tenant.zernioProfileId, actor: tenant.userId },
      before,
      after,
    );
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "afterFactsChanged" } });
    return { ...none, failed: 1 };
  }
}

/**
 * Changed facts: each automation holding the old value takes the new one. Removed facts: each
 * automation sending it is switched off (its card says why). A removed fact that's back: those
 * automations take the new value and go back on (unless another hold keeps them off).
 */
export async function syncFactChanges(
  deps: { db: ServiceClient; social: SocialProvider },
  ctx: { tenantId: string; profileId: string; actor: string },
  before: FactSnapshot,
  after: FactSnapshot,
): Promise<{ updated: number; held: number; restored: number; failed: number }> {
  const changes = factChanges(before, after);
  const holds = await loadHolds(deps.db, ctx.tenantId);
  const back = HELD_FACTS.filter(
    (f) => factValue(after, f) && holds.some((h) => h.reason === "fact_removed" && h.fact === f),
  );
  // failed: automations that may still send an old value (the menu photo's old file stays then).
  const out = { updated: 0, held: 0, restored: 0, failed: 0 };
  if (!changes.length && !back.length) return out;

  const { comments, items } = await loadSwitchables(deps.social, ctx.profileId);
  for (const change of changes) {
    const using = comments.filter((a) => usesFact(a, change.fact, change.from));
    if (!using.length) continue;
    if (change.to) {
      for (const a of using) {
        try {
          await deps.social.updateCommentAutomation({
            id: a.id,
            automation: rewritten(a, { fact: change.fact, from: change.from, to: change.to }),
            signal: AbortSignal.timeout(15_000),
          });
          out.updated += 1;
          await writeAudit(deps.db, {
            tenantId: ctx.tenantId,
            action: "automation_updated",
            actor: ctx.actor,
            details: {
              kind: "comment_dm",
              automationId: a.id,
              via: "business_info",
              fact: change.fact,
            },
          });
        } catch (error) {
          out.failed += 1;
          Sentry.captureException(error, {
            extra: { tenantId: ctx.tenantId, automationId: a.id, step: "syncFactChanges" },
          });
        }
      }
    } else {
      const ids = new Set(using.map((a) => a.id));
      const h = await holdAutomations(deps, {
        tenantId: ctx.tenantId,
        items,
        inScope: (s) => s.kind === "comment" && ids.has(s.id),
        reason: "fact_removed",
        fact: { fact: change.fact, value: change.from },
        actor: ctx.actor,
      });
      out.held += h.held;
      out.failed += h.failed;
    }
  }

  const byId = new Map(comments.map((a) => [a.id, a]));
  for (const fact of back) {
    const to = factValue(after, fact)!;
    const l = await liftHolds(deps, {
      tenantId: ctx.tenantId,
      reason: "fact_removed",
      match: (h) => h.fact === fact,
      actor: ctx.actor,
      before: async (h) => {
        const a = byId.get(h.automationId);
        if (!a || !h.factValue || h.factValue === to) return;
        try {
          await deps.social.updateCommentAutomation({
            id: a.id,
            automation: rewritten(a, { fact, from: h.factValue, to }),
            signal: AbortSignal.timeout(15_000),
          });
        } catch (error) {
          out.failed += 1;
          throw error;
        }
        await writeAudit(deps.db, {
          tenantId: ctx.tenantId,
          action: "automation_updated",
          actor: ctx.actor,
          details: { kind: "comment_dm", automationId: a.id, via: "business_info", fact },
        });
      },
    });
    out.restored += l.restored;
    out.failed += l.failed;
  }
  return out;
}
