import "server-only";
import * as Sentry from "@sentry/nextjs";
import { journeyRow } from "@/lib/journey";
import type { ServiceClient } from "@/lib/supabase/service";
import { isHeavyUse } from "./try-first";

// The heavy-use flag from Try it first (15 Dec), kept for Your day with Waggle (17 Dec).

/**
 * The abuse flag (owner, 15 Dec: no limit, but flagged; review fix 4): this business's
 * practice AI calls in the last day (every call of Your day with Waggle is recorded as `practice`:
 * reading, planning, answers, the post). Past the threshold, one note to staff a day, decided by writing the
 * day's journey key (two answers at once can't both note it, or both miss it). Ids only (rule 10).
 * Never throws.
 */
export async function flagHeavyUse(
  db: ServiceClient,
  who: { tenantId: string; userId: string },
  now = new Date(),
): Promise<void> {
  try {
    const { count } = await db
      .from("ai_usage")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", who.tenantId)
      .eq("source", "practice")
      .gte("created_at", new Date(now.getTime() - 24 * 60 * 60_000).toISOString());
    const n = count ?? 0;
    if (!isHeavyUse(n)) return;
    const day = now.toISOString().slice(0, 10);
    const { data: noted } = await db
      .from("journey_steps")
      .upsert(
        journeyRow(
          {
            userId: who.userId,
            tenantId: who.tenantId,
            step: "try_first_heavy",
            details: { calls: n },
            once: `try_first_heavy:${day}`,
          },
          now,
        ),
        { onConflict: "user_id,once_key", ignoreDuplicates: true },
      )
      .select("id");
    if (!noted?.length) return;
    Sentry.captureMessage("try first: heavy use", {
      level: "warning",
      extra: { userId: who.userId, tenantId: who.tenantId, demoCallsToday: n },
    });
  } catch (e) {
    Sentry.captureException(e, { extra: { userId: who.userId, step: "try_first_flag" } });
  }
}
