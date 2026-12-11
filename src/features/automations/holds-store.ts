import "server-only";
import * as Sentry from "@sentry/nextjs";
import { writeAudit } from "@/lib/audit";
import {
  SocialProviderError,
  type CommentAutomation,
  type SocialProvider,
} from "@/lib/social/types";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  holdKey,
  toHold,
  toRestore,
  type HeldFact,
  type Hold,
  type HoldKind,
  type HoldReason,
  type Switchable,
} from "./holds";
import { FOLLOWUP_SEQUENCE_NAME } from "./quiet-leads-store";

// Part 3 (decisions 11, 12, 13 of 10 Dec): Waggle switches automations off for a reason and back
// on when the reason goes, through SocialProvider (rule 1). automation_holds remembers which were
// on; every change is audited (rule 11), ids only (rule 10).

export interface HoldDeps {
  db: ServiceClient;
  social: SocialProvider;
}

const CALL_MS = 15_000;

/** The brand's holds. */
export async function loadHolds(db: ServiceClient, tenantId: string): Promise<Hold[]> {
  const { data, error } = await db
    .from("automation_holds")
    .select("kind, automation_id, reason, social_account_id, fact, fact_value")
    .eq("tenant_id", tenantId)
    .limit(2000);
  if (error) throw new Error(`automation_holds read failed: ${error.message}`);
  return (data ?? []).map((r) => ({
    kind: r.kind as HoldKind,
    automationId: r.automation_id,
    reason: r.reason as HoldReason,
    socialAccountId: r.social_account_id,
    fact: (r.fact as HeldFact | null) ?? null,
    factValue: r.fact_value,
  }));
}

/**
 * Every automation of the brand Waggle can switch: comment automations, chat flows and links,
 * and sequences (the quiet-lead follow-ups' own sequences are Waggle's, not the owner's).
 */
export async function loadSwitchables(
  social: SocialProvider,
  profileId: string,
): Promise<{ items: Switchable[]; comments: CommentAutomation[] }> {
  const opts = { profileId, signal: AbortSignal.timeout(10_000) };
  const [comments, flows, sequences] = await Promise.all([
    social.listCommentAutomations(opts),
    social.listWorkflows(opts),
    social.listSequences(opts),
  ]);
  return {
    comments,
    items: [
      ...comments.map((a) => ({
        kind: "comment" as const,
        id: a.id,
        on: a.isActive,
        accountId: a.accountId,
      })),
      ...flows.map((f) => ({
        kind: "flow" as const,
        id: f.id,
        on: f.status === "active",
        accountId: null,
      })),
      ...sequences
        .filter((s) => s.name !== FOLLOWUP_SEQUENCE_NAME)
        .map((s) => ({
          kind: "sequence" as const,
          id: s.id,
          on: s.status === "active",
          accountId: s.accountId,
        })),
    ],
  };
}

/** Zernio no longer has it (deleted there): nothing to switch. */
const isGone = (error: unknown) =>
  error instanceof SocialProviderError && error.details.status === 404;

/** Switches one automation on or off in Zernio. */
export async function switchAutomation(
  social: SocialProvider,
  item: { kind: HoldKind; id: string },
  on: boolean,
): Promise<void> {
  const signal = AbortSignal.timeout(CALL_MS);
  if (item.kind === "comment") {
    await social.updateCommentAutomation({ id: item.id, isActive: on, signal });
  } else if (item.kind === "flow") {
    await social.setWorkflowActive({ id: item.id, active: on, signal });
  } else {
    await social.setSequenceActive({ id: item.id, active: on, signal });
  }
}

/**
 * Holds the automations in scope for a reason: the ones on are switched off; held ones stay off
 * until this hold is lifted too. One Zernio refuses is left as it is (Sentry, ids only).
 */
export async function holdAutomations(
  deps: HoldDeps,
  input: {
    tenantId: string;
    items: readonly Switchable[];
    inScope: (s: Switchable) => boolean;
    reason: HoldReason;
    socialAccountId?: string | null;
    fact?: { fact: HeldFact; value: string } | null;
    actor: string;
    /** Out of time: stops before the next switch (`stopped`); the next run goes on. */
    shouldContinue?: () => boolean;
  },
): Promise<{ held: number; failed: number; stopped?: boolean }> {
  const existing = await loadHolds(deps.db, input.tenantId);
  const { hold } = toHold(input.items, existing, input.inScope);
  let held = 0;
  let failed = 0;
  let stopped = false;
  for (const item of hold) {
    if (input.shouldContinue && !input.shouldContinue()) {
      stopped = true;
      break;
    }
    if (item.on) {
      try {
        await switchAutomation(deps.social, item, false);
      } catch (error) {
        // Deleted in Zernio: nothing to switch off or hold.
        if (isGone(error)) continue;
        failed += 1;
        Sentry.captureException(error, {
          extra: { tenantId: input.tenantId, automationId: item.id, step: "holdAutomations" },
        });
        continue;
      }
    }
    const already = existing.some(
      (h) =>
        h.kind === item.kind &&
        h.automationId === item.id &&
        h.reason === input.reason &&
        (h.fact ?? null) === (input.fact?.fact ?? null),
    );
    if (!already) {
      const { error } = await deps.db.from("automation_holds").insert({
        tenant_id: input.tenantId,
        kind: item.kind,
        automation_id: item.id,
        reason: input.reason,
        social_account_id: input.reason === "disconnected" ? (input.socialAccountId ?? null) : null,
        fact: input.fact?.fact ?? null,
        fact_value: input.fact?.value ?? null,
      });
      // Two runs at once: the unique index keeps one.
      if (error && !/duplicate key/i.test(error.message)) {
        throw new Error(`automation_holds insert failed: ${error.message}`);
      }
    }
    held += 1;
  }
  if (held || failed) {
    await writeAudit(deps.db, {
      tenantId: input.tenantId,
      action: "automations_held",
      actor: input.actor,
      details: {
        reason: input.reason,
        held,
        failed,
        ...(input.socialAccountId ? { accountId: input.socialAccountId } : {}),
        ...(input.fact ? { fact: input.fact.fact } : {}),
      },
    });
  }
  return { held, failed, ...(stopped ? { stopped } : {}) };
}

/**
 * Lifts the holds that match: those automations with no hold left go back on. Before going back
 * on, `before(hold)` may change it (a fact that's back: the automation takes its new value).
 * Switched on first, then the hold goes (staging QA, 10 Dec): one Zernio refuses keeps its hold,
 * so it's tried again the next time instead of staying off for good. One deleted in Zernio loses
 * its hold.
 */
export async function liftHolds(
  deps: HoldDeps,
  input: {
    tenantId: string;
    match: (h: Hold) => boolean;
    reason: HoldReason;
    actor: string;
    before?: (hold: Hold) => Promise<void>;
    /** Out of time: the rest keep their holds (`stopped`); the next run goes on. */
    shouldContinue?: () => boolean;
  },
): Promise<{ restored: number; failed: number; stopped?: boolean }> {
  const all = await loadHolds(deps.db, input.tenantId);
  const lifted = all.filter((h) => h.reason === input.reason && input.match(h));
  if (!lifted.length) return { restored: 0, failed: 0 };
  for (const h of lifted) {
    if (input.before) {
      try {
        await input.before(h);
      } catch (error) {
        Sentry.captureException(error, {
          extra: { tenantId: input.tenantId, automationId: h.automationId, step: "liftHolds" },
        });
      }
    }
  }
  let restored = 0;
  let failed = 0;
  const stillOff = new Set<string>();
  let stopped = false;
  for (const item of toRestore(all, lifted)) {
    if (stopped || (input.shouldContinue && !input.shouldContinue())) {
      stopped = true;
      stillOff.add(holdKey(item.kind, item.id));
      continue;
    }
    try {
      await switchAutomation(deps.social, item, true);
      restored += 1;
    } catch (error) {
      if (isGone(error)) continue;
      failed += 1;
      stillOff.add(holdKey(item.kind, item.id));
      Sentry.captureException(error, {
        extra: { tenantId: input.tenantId, automationId: item.id, step: "liftHolds" },
      });
    }
  }
  let gone = 0;
  for (const h of lifted) {
    if (stillOff.has(holdKey(h.kind, h.automationId))) continue;
    gone += 1;
    let q = deps.db
      .from("automation_holds")
      .delete()
      .eq("tenant_id", input.tenantId)
      .eq("kind", h.kind)
      .eq("automation_id", h.automationId)
      .eq("reason", h.reason);
    q = h.fact ? q.eq("fact", h.fact) : q.is("fact", null);
    const { error } = await q;
    if (error) throw new Error(`automation_holds delete failed: ${error.message}`);
  }
  await writeAudit(deps.db, {
    tenantId: input.tenantId,
    action: "automations_restored",
    actor: input.actor,
    details: { reason: input.reason, lifted: gone, restored, failed },
  });
  return { restored, failed, ...(stopped ? { stopped } : {}) };
}

/**
 * The owner switched one on or off, or deleted it: Waggle's holds on it go (their choice wins;
 * one they switched off never comes back on by itself).
 */
export async function clearHolds(
  db: ServiceClient,
  tenantId: string,
  item: { kind: HoldKind; id: string },
): Promise<void> {
  await db
    .from("automation_holds")
    .delete()
    .eq("tenant_id", tenantId)
    .eq("kind", item.kind)
    .eq("automation_id", item.id);
}

/** The owner paused the brand's automations (decision 11). */
export async function automationsPaused(db: ServiceClient, tenantId: string): Promise<boolean> {
  const { data, error } = await db
    .from("tenants")
    .select("automations_paused")
    .eq("id", tenantId)
    .single();
  if (error) throw new Error(`tenants read failed: ${error.message}`);
  return !!data?.automations_paused;
}

/**
 * While automations are paused (staging QA, 10 Dec), one the owner makes or turns on waits, off
 * with a "paused" hold, so it comes on with the rest when they're turned back on (its card says
 * "Paused: all automations paused"). Call after clearHolds. Audited.
 */
export async function holdWhilePaused(
  db: ServiceClient,
  input: { tenantId: string; item: { kind: HoldKind; id: string }; actor: string },
): Promise<void> {
  const { error } = await db.from("automation_holds").insert({
    tenant_id: input.tenantId,
    kind: input.item.kind,
    automation_id: input.item.id,
    reason: "paused",
  });
  if (error && !/duplicate key/i.test(error.message)) {
    throw new Error(`automation_holds insert failed: ${error.message}`);
  }
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "automations_held",
    actor: input.actor,
    details: { reason: "paused", held: 1, failed: 0, automationId: input.item.id },
  });
}

/** Held automation ids (they count as on for a word clash: they come back on). */
export async function heldIds(db: ServiceClient, tenantId: string): Promise<Set<string>> {
  const holds = await loadHolds(db, tenantId).catch(() => [] as Hold[]);
  return new Set(holds.filter((h) => h.kind === "comment").map((h) => h.automationId));
}

/** Holds by card key ("comment:<id>"), for My automations' lines. */
export function holdsByKey(holds: readonly Hold[]): Map<string, Hold[]> {
  const out = new Map<string, Hold[]>();
  for (const h of holds) {
    const key = holdKey(h.kind, h.automationId);
    out.set(key, [...(out.get(key) ?? []), h]);
  }
  return out;
}

/**
 * Decision 11: "Only automations" (or "Everything") pauses the brand's automations; turning them
 * back on switches on only the ones Waggle switched off. The owner's choice, audited. When Zernio
 * refuses to switch one (staging QA, 10 Dec) it throws and the switch isn't saved, so the owner
 * sees it didn't work and tries again (what was switched stays held, so a second try finishes).
 */
export async function setAutomationsPaused(
  deps: HoldDeps,
  input: { tenantId: string; profileId: string | null; paused: boolean; actor: string },
): Promise<void> {
  if (input.profileId) {
    let failed = 0;
    if (input.paused) {
      const { items } = await loadSwitchables(deps.social, input.profileId);
      ({ failed } = await holdAutomations(deps, {
        tenantId: input.tenantId,
        items,
        inScope: () => true,
        reason: "paused",
        actor: input.actor,
      }));
    } else {
      ({ failed } = await liftHolds(deps, {
        tenantId: input.tenantId,
        match: () => true,
        reason: "paused",
        actor: input.actor,
      }));
    }
    if (failed)
      throw new Error(`${failed} automation(s) not switched ${input.paused ? "off" : "on"}`);
  }
  const { error } = await deps.db
    .from("tenants")
    .update({ automations_paused: input.paused })
    .eq("id", input.tenantId);
  if (error) throw new Error(`tenants update failed: ${error.message}`);
  await writeAudit(deps.db, {
    tenantId: input.tenantId,
    action: input.paused ? "automations_paused" : "automations_resumed",
    actor: input.actor,
  });
}

/** Accounts handled per job run (each can mean many switches, 15 s each at worst). */
const ACCOUNTS_PER_RUN = 5;
/** An account Zernio refused waits this long before the next try (staging QA, 10 Dec). */
export const SYNC_RETRY_MS = 15 * 60_000;

/**
 * Decision 12, a job step (the webhook only stores, rule 3): an account that disconnected has its
 * automations stopped; one that's back has the ones that were on switched back on. An account is
 * done once per status change (social_accounts.automations_held).
 */
export async function syncAccountAutomations(deps: {
  db: ServiceClient;
  social: () => SocialProvider;
  shouldContinue?: () => boolean;
  now?: Date;
}): Promise<{ held: number; restored: number }> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  const retryAfter = new Date(now.getTime() - SYNC_RETRY_MS).toISOString();
  const { data: rows, error } = await db
    .from("social_accounts")
    .select(
      "id, tenant_id, zernio_account_id, status, automations_held, tenants!inner (zernio_profile_id)",
    )
    .or(
      "and(status.eq.disconnected,automations_held.eq.false),and(status.neq.disconnected,automations_held.eq.true)",
    )
    // Offboarded or purged brands: their automations aren't Waggle's to switch any more.
    .is("tenants.offboarded_at", null)
    .is("tenants.purged_at", null)
    .or(`automations_sync_failed_at.is.null,automations_sync_failed_at.lt.${retryAfter}`)
    .order("automations_sync_failed_at", { ascending: true, nullsFirst: true })
    .limit(ACCOUNTS_PER_RUN);
  if (error) throw new Error(`social_accounts read failed: ${error.message}`);
  let held = 0;
  let restored = 0;
  for (const row of rows ?? []) {
    if (deps.shouldContinue && !deps.shouldContinue()) break;
    const gone = row.status === "disconnected";
    const profileId = (row.tenants as { zernio_profile_id: string | null } | null)
      ?.zernio_profile_id;
    try {
      const social = deps.social();
      let r: { failed: number; stopped?: boolean } = { failed: 0 };
      if (profileId && gone) {
        const { items } = await loadSwitchables(social, profileId);
        const h = await holdAutomations(
          { db, social },
          {
            tenantId: row.tenant_id,
            items,
            inScope: (s) => s.accountId === row.zernio_account_id,
            reason: "disconnected",
            socialAccountId: row.id,
            actor: "system",
            shouldContinue: deps.shouldContinue,
          },
        );
        held += h.held;
        r = h;
      } else if (profileId) {
        const l = await liftHolds(
          { db, social },
          {
            tenantId: row.tenant_id,
            match: (h) => h.socialAccountId === row.id,
            reason: "disconnected",
            actor: "system",
            shouldContinue: deps.shouldContinue,
          },
        );
        restored += l.restored;
        r = l;
      }
      // Out of time half-way: the next run goes on from where this one stopped.
      if (r.stopped) break;
      if (r.failed) throw new Error(`${r.failed} automation(s) not switched`);
      await db
        .from("social_accounts")
        .update({ automations_held: gone, automations_sync_failed_at: null })
        .eq("id", row.id);
    } catch (err) {
      // Zernio unreachable or refusing: tried again in 15 minutes, not every run.
      Sentry.captureException(err, {
        extra: { tenantId: row.tenant_id, accountId: row.id, step: "syncAccountAutomations" },
      });
      await db
        .from("social_accounts")
        .update({ automations_sync_failed_at: now.toISOString() })
        .eq("id", row.id);
    }
  }
  return { held, restored };
}
