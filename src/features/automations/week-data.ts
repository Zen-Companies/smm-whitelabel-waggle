import "server-only";
import * as Sentry from "@sentry/nextjs";
import { cache } from "react";
import type {
  CommentAutomation,
  CommentAutomationLogEntry,
  SocialProvider,
} from "@/lib/social/types";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import {
  automationWeek,
  automationsWeekCounts,
  reachesPastWeek,
  weekStart,
  type AutomationWeek,
  type AutomationsWeekCounts,
} from "./week";

// Automations round 2 (approved 9 Dec): each automation's week from Zernio's run logs. Never slows
// a page down: every call has a short timeout and runs in parallel; a failure leaves that
// automation out (its row shows what it showed before, Today hides the section).

const PAGE = 100;
const PAGES_MAX = 3;
/** Automations read at most (the newest first): Today never fans out further. */
const AUTOMATIONS_MAX = 20;

async function weekOf(
  social: SocialProvider,
  id: string,
  now: Date,
  timeoutMs: number,
): Promise<AutomationWeek> {
  const entries: CommentAutomationLogEntry[] = [];
  for (let page = 0; page < PAGES_MAX; page += 1) {
    const res = await social.listCommentAutomationLogs({
      id,
      limit: PAGE,
      skip: page * PAGE,
      signal: AbortSignal.timeout(timeoutMs),
    });
    entries.push(...res.entries);
    if (!res.hasMore || reachesPastWeek(res.entries, now)) break;
  }
  return automationWeek(entries, now);
}

/** This week of each automation, by id; one that couldn't be read is left out. */
export async function loadAutomationWeeks(
  social: SocialProvider,
  automations: Pick<CommentAutomation, "id">[],
  now: Date,
  timeoutMs = 5_000,
): Promise<Map<string, AutomationWeek>> {
  const out = new Map<string, AutomationWeek>();
  const results = await Promise.allSettled(
    automations
      .slice(0, AUTOMATIONS_MAX)
      .map(async (a) => [a.id, await weekOf(social, a.id, now, timeoutMs)] as const),
  );
  for (const r of results) if (r.status === "fulfilled") out.set(r.value[0], r.value[1]);
  return out;
}

/** Quiet leads followed up this week (our own records: the audit of each follow-up sent). */
export async function quietLeadsThisWeek(db: ServiceClient, tenantId: string, now: Date) {
  const { count, error } = await db
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("action", "lead_followed_up")
    .gte("created_at", weekStart(now).toISOString());
  if (error) throw new Error(`audit_log follow-ups count failed: ${error.message}`);
  return count ?? 0;
}

/**
 * "Automations this week" on Today and the no-card home (once per request): the DMs the brand's automations sent this
 * week and the quiet leads followed up. Null on any failure (the section hides).
 */
export const loadAutomationsWeek = cache(
  async (tenantId: string, profileId: string | null): Promise<AutomationsWeekCounts | null> => {
    const now = new Date();
    try {
      const social = getSocialProvider();
      const [automations, quietLeads] = await Promise.all([
        profileId
          ? social.listCommentAutomations({ profileId, signal: AbortSignal.timeout(4_000) })
          : Promise.resolve([] as CommentAutomation[]),
        quietLeadsThisWeek(getServiceClient(), tenantId, now),
      ]);
      const weeks = await loadAutomationWeeks(social, automations, now, 4_000);
      return automationsWeekCounts(
        automations.flatMap((a) => {
          const week = weeks.get(a.id);
          return week ? [{ automation: a, week }] : [];
        }),
        quietLeads,
      );
    } catch (error) {
      Sentry.captureException(error, { extra: { tenantId, step: "on_its_own" } });
      return null;
    }
  },
);
