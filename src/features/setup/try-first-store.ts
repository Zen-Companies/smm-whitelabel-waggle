import "server-only";
import * as Sentry from "@sentry/nextjs";
import { embedEntry, pendingGoogleFacts, type KbMatch } from "@/features/knowledge-base";
import type { LlmClient } from "@/lib/llm";
import { writeAudit } from "@/lib/audit";
import { journeyRow } from "@/lib/journey";
import type { ServiceClient } from "@/lib/supabase/service";
import { isHeavyUse, type DemoFacts } from "./try-first";

// Try it first (board approved 15 Dec): the database side. What the owner told Waggle becomes
// Teach Waggle facts marked "to check" (found_source owner_demo), searchable at once.

/**
 * Replaces this business's earlier Try it first facts with these (a new sentence or photo
 * replaces, never adds), saved "to check" and embedded now so the demo can find them. Only earlier
 * facts still "to check" are replaced: one the owner confirmed stays (review fix 2). The new ones
 * go in first, so a failed insert never loses the old ones. Audited with counts only (rule 11).
 * Returns the facts as saved.
 */
export async function replaceDemoFacts(
  deps: { db: ServiceClient; llm: LlmClient },
  who: { tenantId: string; userId: string; via: "sentence" | "photo" },
  facts: DemoFacts["facts"],
): Promise<{ title: string; content: string }[]> {
  const { db } = deps;
  const { tenantId } = who;
  if (!facts.length) return [];
  const { data: earlier, error: readError } = await db
    .from("kb_entries")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("found_source", "owner_demo")
    .eq("needs_check", true);
  if (readError) throw new Error(`try first: reading earlier facts failed: ${readError.message}`);
  const { data, error } = await db
    .from("kb_entries")
    .insert(
      facts.map((f) => ({
        tenant_id: tenantId,
        title: f.title,
        content: f.content,
        needs_check: true,
        found_kind: f.kind,
        found_source: "owner_demo",
      })),
    )
    .select("id, title, content");
  if (error) throw new Error(`try first: saving facts failed: ${error.message}`);
  const oldIds = (earlier ?? []).map((r) => r.id);
  if (oldIds.length) {
    const { error: delError } = await db.from("kb_entries").delete().in("id", oldIds);
    if (delError) throw new Error(`try first: clearing earlier facts failed: ${delError.message}`);
  }
  await writeAudit(db, {
    tenantId,
    action: "try_first_facts_saved",
    actor: who.userId,
    details: { count: data?.length ?? 0, deleted: oldIds.length, via: who.via },
  });
  // Searchable at once (not left for the background job).
  for (const row of data ?? []) {
    await embedEntry(deps, row.id).catch((e: unknown) =>
      Sentry.captureException(e, {
        extra: { tenantId, kbEntryId: row.id, step: "try_first_embed" },
      }),
    );
  }
  return (data ?? []).map((r) => ({ title: r.title, content: r.content }));
}

/** Google's details the owner confirmed in Try it first, as facts the reply engine can use. */
export async function heldGoogleFacts(db: ServiceClient, tenantId: string): Promise<KbMatch[]> {
  const { data: row } = await db
    .from("business_listings")
    .select("state, candidates, pending_facts")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (!row) return [];
  return pendingGoogleFacts(row).map((f) => ({
    id: `google-${f.key}`,
    title: f.title,
    content: f.content,
    similarity: 1,
  }));
}

/** The business's Try it first and Google facts, for making new questions. */
export async function demoFactsOf(
  db: ServiceClient,
  tenantId: string,
): Promise<{ title: string; content: string }[]> {
  const { data } = await db
    .from("kb_entries")
    .select("title, content")
    .eq("tenant_id", tenantId)
    .eq("found_source", "owner_demo")
    .limit(20);
  const google = await heldGoogleFacts(db, tenantId);
  return [...(data ?? []), ...google.map((g) => ({ title: g.title, content: g.content }))];
}

/**
 * A row for the Google lookup or the website before connecting. After a Google search in Try it
 * first, the lookup at first connect skips it; with only a website, it doesn't (review fix 7:
 * listing-searched.ts).
 */
export async function ensureListingRow(db: ServiceClient, tenantId: string): Promise<void> {
  const { error } = await db
    .from("business_listings")
    .upsert(
      { tenant_id: tenantId, state: "not_found" },
      { onConflict: "tenant_id", ignoreDuplicates: true },
    );
  if (error) throw new Error(`try first: listing row failed: ${error.message}`);
}

/**
 * The abuse flag (owner, 15 Dec: no limit, but flagged; review fix 4): this business's Try it
 * first AI calls in the last day (every demo call is recorded as `practice`: fact reading,
 * questions, photo, answers). Past the threshold, one note to staff a day, decided by writing the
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

/**
 * "Not you?" on Try it first's found card: Google's details go at once, even after they were
 * added (the card shows them straight away), and it's audited like Not me in setup.
 */
export async function forgetListingForTry(
  db: ServiceClient,
  tenantId: string,
  userId: string,
  now = new Date(),
): Promise<void> {
  const { error } = await db
    .from("business_listings")
    .update({
      state: "not_me",
      place_id: null,
      candidates: [],
      google_until: null,
      pending_facts: [],
      answered_at: now.toISOString(),
      answered_by: userId,
      updated_at: now.toISOString(),
    })
    .eq("tenant_id", tenantId);
  if (error) throw new Error(`try first: forgetting the listing failed: ${error.message}`);
  await writeAudit(db, {
    tenantId,
    action: "listing_not_me",
    actor: userId,
    details: { via: "try_first" },
  });
}
