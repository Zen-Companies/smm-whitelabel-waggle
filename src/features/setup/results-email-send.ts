import "server-only";
import * as Sentry from "@sentry/nextjs";
import { loadCatchUpProgress } from "@/features/catch-up";
import { writeAudit } from "@/lib/audit";
import { createConfirmOpenLink, unconfirmedUserIds } from "@/lib/email/confirmations";
import type { Mailer } from "@/lib/email/mailer";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { platformLabel } from "@/lib/social/platforms";
import type { ServiceClient } from "@/lib/supabase/service";
import { validTimeZone } from "@/lib/time/zone";
import { planForTenant } from "./next-posts-data";
import { isReadPath, messagesUnknown, parseReadAnswers, wantTag } from "./quiet-path";
import { ensureReadPath } from "./read-answers";
import {
  FIRST_POST_PATH,
  RESULTS_EMAIL_WINDOW_MS,
  resultsEmailDecision,
  resultsEmailFor,
  resultsEmailRecipients,
  type TeamMember,
} from "./results-email";

// Quiet accounts, part 4: the results email, the jobs route step. Bounded (a few businesses per
// run) and once per business: tenants.results_email_state is claimed ('sending') before sending
// and settled ('sent' or 'skipped'); a failed send frees the claim for a later run, and the
// mailer's idempotency key keeps anyone from getting it twice. Sends nothing with
// QUIET_PATH_ENABLED off. Numbers only, never message text; ids and counts in logs (rule 10).

const PER_RUN = 10;

export interface ResultsEmailDeps {
  db: ServiceClient;
  mailer: Mailer;
  appUrl: string;
  now?: Date;
  shouldContinue: () => boolean;
  /** Tests; else QUIET_PATH_ENABLED. */
  enabled?: boolean;
  /** Tests: only this business. */
  tenantId?: string;
}

export interface ResultsEmailSummary {
  sent: number;
  skipped: number;
  failed: number;
}

interface TenantRow {
  id: string;
  name: string;
  name_pending: boolean;
  organization_id: string | null;
  read_path: string | null;
  read_path_at: string | null;
  read_answers: unknown;
  results_email_state: string | null;
  offboarded_at: string | null;
}

async function settleSkipped(db: ServiceClient, tenantId: string, reason: string, now: Date) {
  const { data, error } = await db
    .from("tenants")
    .update({ results_email_state: "skipped", results_email_at: now.toISOString() })
    .eq("id", tenantId)
    .is("results_email_state", null)
    .select("id");
  if (error) throw new Error(`results email: settling failed: ${error.message}`);
  if (!data?.length) return;
  await writeAudit(db, {
    tenantId,
    action: "results_email_skipped",
    actor: "system",
    details: { reason },
  });
}

/** The next posts' days and times at the best hours, when both they and the zone are known. */
async function bestTimesFor(db: ServiceClient, t: TenantRow, often: string | null, now: Date) {
  if (!t.organization_id) return null;
  const { data: bill } = await db
    .from("org_billing")
    .select("time_zone")
    .eq("organization_id", t.organization_id)
    .maybeSingle();
  if (!bill?.time_zone || validTimeZone(bill.time_zone) !== bill.time_zone) return null;
  const plan = await planForTenant(db, t.id, { timeZone: bill.time_zone, often, now });
  return plan.best ? plan.times : null;
}

async function handleTenant(
  deps: ResultsEmailDeps,
  t: TenantRow,
  now: Date,
): Promise<"sent" | "skipped"> {
  const { db } = deps;
  const path = isReadPath(t.read_path) ? t.read_path : null;
  if (!path || path === "busy" || !t.organization_id) {
    await settleSkipped(db, t.id, "not_quiet", now);
    return "skipped";
  }
  const progress = await loadCatchUpProgress(db, t.id, now);
  if (!progress) {
    await settleSkipped(db, t.id, "no_read", now);
    return "skipped";
  }

  const { data: team, error: teamErr } = await db.rpc("organization_team", {
    p_org: t.organization_id,
  });
  if (teamErr) throw new Error(`results email: reading the team failed: ${teamErr.message}`);
  const members: TeamMember[] = (team ?? []).map((m) => ({
    userId: m.user_id,
    role: m.role,
    email: m.email,
    fullName: m.full_name,
    allBrands: m.all_brands,
    tenantIds: m.tenant_ids ?? [],
  }));
  const ownerIds = members.filter((m) => m.role === "owner").map((m) => m.userId);
  const [unconfirmed, { data: optedOut, error: optErr }] = await Promise.all([
    unconfirmedUserIds(db, ownerIds),
    ownerIds.length
      ? db.from("email_opt_outs").select("user_id").eq("kind", "check_in").in("user_id", ownerIds)
      : Promise.resolve({ data: [] as { user_id: string }[], error: null }),
  ]);
  if (optErr) throw new Error(`results email: reading opt-outs failed: ${optErr.message}`);
  const reach = resultsEmailRecipients(members, {
    tenantId: t.id,
    unconfirmed,
    optedOut: new Set((optedOut ?? []).map((o) => o.user_id)),
  });
  if (!reach.to.length) {
    await settleSkipped(db, t.id, reach.reason, now);
    return "skipped";
  }

  // Claim: one run sends it. Already claimed or settled: nothing to do.
  const { data: claimed, error: claimErr } = await db
    .from("tenants")
    .update({ results_email_state: "sending", results_email_at: now.toISOString() })
    .eq("id", t.id)
    .is("results_email_state", null)
    .select("id");
  if (claimErr) throw new Error(`results email: claiming failed: ${claimErr.message}`);
  if (!claimed?.length) return "skipped";

  const answers = parseReadAnswers(t.read_answers);
  const messages = progress.commentsFound + progress.messagesFound;
  const postsFound = progress.postsFound ?? null;
  const { tag } = wantTag(answers, { postsFound, messagesFound: messages, followers: null });
  try {
    const bestTimes = await bestTimesFor(db, t, answers.often?.value ?? null, now).catch(
      () => null,
    );
    for (const owner of reach.to) {
      // Onboarding fix 1: an Owner who hasn't confirmed gets it too; the button confirms the
      // address and opens step 2. Confirmed Owners keep the plain sign-in link.
      const buttonHref = owner.confirmed
        ? null
        : await createConfirmOpenLink(db, {
            userId: owner.userId,
            email: owner.email,
            next: FIRST_POST_PATH,
            appUrl: deps.appUrl,
            now,
          });
      const email = resultsEmailFor(path, {
        firstName: owner.firstName,
        businessName: t.name_pending ? null : t.name,
        handle: progress.handle,
        platform: platformLabel(progress.platform),
        postsFound,
        messages,
        waiting: progress.waiting,
        readOk: !progress.readFailed,
        tag,
        bestTimes,
        appUrl: deps.appUrl,
        buttonHref,
      });
      if (!email) continue;
      await deps.mailer.send({
        to: [owner.email],
        subject: email.subject,
        text: email.text,
        html: email.html,
        // A retry after a lost response doesn't send twice.
        idempotencyKey: `results-email:${t.id}:${owner.userId}`,
      });
    }
  } catch (error) {
    // Not everything went out: free the claim so a later run in the window retries.
    await db
      .from("tenants")
      .update({ results_email_state: null, results_email_at: null })
      .eq("id", t.id)
      .eq("results_email_state", "sending");
    throw error;
  }
  const { error: doneErr } = await db
    .from("tenants")
    .update({ results_email_state: "sent", results_email_at: new Date().toISOString() })
    .eq("id", t.id)
    .eq("results_email_state", "sending");
  if (doneErr) throw new Error(`results email: settling failed: ${doneErr.message}`);
  await writeAudit(db, {
    tenantId: t.id,
    action: "results_email_sent",
    actor: "system",
    details: {
      path,
      tag,
      recipients: reach.to.length,
      unconfirmedRecipients: reach.to.filter((o) => !o.confirmed).map((o) => o.userId),
      postsFound,
      messages,
      waiting: progress.waiting,
    },
  });
  return "sent";
}

/**
 * The results emails that are due: quiet and new paths saved in the last day and not handled
 * yet. Nothing at all while QUIET_PATH_ENABLED is off.
 */
export async function sendResultsEmails(deps: ResultsEmailDeps): Promise<ResultsEmailSummary> {
  const summary: ResultsEmailSummary = { sent: 0, skipped: 0, failed: 0 };
  const enabled = deps.enabled ?? quietPathEnabled();
  if (!enabled) return summary;
  const { db } = deps;
  const now = deps.now ?? new Date();
  await settleReadPaths(deps, now);
  let query = db
    .from("tenants")
    .select(
      "id, name, name_pending, organization_id, read_path, read_path_at, read_answers, results_email_state, offboarded_at",
    )
    .in("read_path", ["quiet", "new"])
    .is("results_email_state", null)
    .is("offboarded_at", null)
    .gte("read_path_at", new Date(now.getTime() - RESULTS_EMAIL_WINDOW_MS).toISOString());
  if (deps.tenantId) query = query.eq("id", deps.tenantId);
  const { data, error } = await query.order("read_path_at", { ascending: true }).limit(50);
  if (error) throw new Error(`results email: reading businesses failed: ${error.message}`);

  let looked = 0;
  for (const t of (data ?? []) as TenantRow[]) {
    const decision = resultsEmailDecision({
      enabled,
      path: t.read_path,
      pathAt: t.read_path_at,
      state: t.results_email_state,
      offboarded: !!t.offboarded_at,
      now,
    });
    if (decision !== "send") continue;
    if (looked >= PER_RUN || !deps.shouldContinue()) break;
    looked += 1;
    try {
      const outcome = await handleTenant(deps, t, now);
      summary[outcome] += 1;
    } catch (e) {
      summary.failed += 1;
      Sentry.captureException(e, { extra: { tenantId: t.id, step: "results_email" } });
    }
  }
  return summary;
}

/**
 * A read that finished while nobody was looking (the owner closed the tab): its path is saved
 * here, the same way the setup screen saves it, so the results email still goes to quiet owners
 * (the email is for exactly them). First setups only: setup not done, read in the last day.
 */
async function settleReadPaths(deps: ResultsEmailDeps, now: Date): Promise<void> {
  const { db } = deps;
  const since = new Date(now.getTime() - RESULTS_EMAIL_WINDOW_MS).toISOString();
  const { data: reads, error } = await db
    .from("catch_ups")
    .select("tenant_id")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(`results email: reading recent reads failed: ${error.message}`);
  const ids = [...new Set((reads ?? []).map((r) => r.tenant_id))].filter(
    (id) => !deps.tenantId || id === deps.tenantId,
  );
  if (!ids.length) return;
  const { data: tenants } = await db
    .from("tenants")
    .select("id, organization_id")
    .in("id", ids)
    .is("read_path", null)
    .is("setup_done_at", null)
    .is("offboarded_at", null);
  for (const t of tenants ?? []) {
    if (!deps.shouldContinue()) return;
    try {
      if (!t.organization_id) continue;
      const p = await loadCatchUpProgress(db, t.id, now);
      if (!p || p.phase === "reading") continue;
      await ensureReadPath(
        db,
        { tenantId: t.id, organizationId: t.organization_id, actor: "system" },
        {
          messages: p.commentsFound + p.messagesFound,
          postsFound: p.postsFound ?? null,
          readOk: !p.readFailed,
          // Onboarding fix 4: never "quiet" on comments alone; waits until the owner decides.
          messagesUnknown: messagesUnknown(p),
        },
        now,
      );
    } catch (e) {
      Sentry.captureException(e, { extra: { tenantId: t.id, step: "results_email_path" } });
    }
  }
}
