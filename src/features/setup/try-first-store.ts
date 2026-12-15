import "server-only";
import * as Sentry from "@sentry/nextjs";
import { embedEntry, pendingGoogleFacts, type KbMatch } from "@/features/knowledge-base";
import type { LlmClient } from "@/lib/llm";
import { writeAudit } from "@/lib/audit";
import type { ServiceClient } from "@/lib/supabase/service";
import { isHeavyUse, type DemoFacts } from "./try-first";

// Try it first (board approved 15 Dec): the database side. What the owner told Waggle becomes
// Teach Waggle facts marked "to check" (found_source owner_demo), searchable at once.

/**
 * Replaces this business's earlier Try it first facts with these (a new sentence or photo
 * replaces, never adds), saved "to check" and embedded now so the demo can find them. Returns
 * the facts as saved.
 */
export async function replaceDemoFacts(
  deps: { db: ServiceClient; llm: LlmClient },
  tenantId: string,
  facts: DemoFacts["facts"],
): Promise<{ title: string; content: string }[]> {
  const { db } = deps;
  const { error: delError } = await db
    .from("kb_entries")
    .delete()
    .eq("tenant_id", tenantId)
    .eq("found_source", "owner_demo");
  if (delError) throw new Error(`try first: clearing earlier facts failed: ${delError.message}`);
  if (!facts.length) return [];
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

/** A row for the Google lookup before connecting (the lookup at first connect then skips it). */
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
 * The abuse flag (owner, 15 Dec: no limit, but flagged): one note to staff the first time a login
 * passes the day's threshold. Ids only (rule 10). Never throws.
 */
export async function flagHeavyUse(
  db: ServiceClient,
  userId: string,
  now = new Date(),
): Promise<void> {
  try {
    const { count } = await db
      .from("journey_steps")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("step", "try_first_answered")
      .gte("at", new Date(now.getTime() - 24 * 60 * 60_000).toISOString());
    const n = count ?? 0;
    // Exactly one past the threshold: once a day, not on every answer after it.
    if (isHeavyUse(n) && !isHeavyUse(n - 1)) {
      Sentry.captureMessage("try first: heavy use", {
        level: "warning",
        extra: { userId, answersToday: n },
      });
    }
  } catch (e) {
    Sentry.captureException(e, { extra: { userId, step: "try_first_flag" } });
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
