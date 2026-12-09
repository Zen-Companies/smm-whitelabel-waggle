import "server-only";
import { z } from "zod";
import type { ServiceClient } from "@/lib/supabase/service";

// Automations round 2 (approved 9 Dec): the owner's answer to "Waggle can do these on its own" is
// kept in the audit log (rule 11 writes it anyway), so the screen shows once and no table is
// added. A switched-on "Comment WIN to enter" waits there for the next post: the composer opens
// with that word switched on until a post is made after it.

export const SUGGESTIONS_DECIDED = "automation_suggestions_decided";

const detailsSchema = z.object({
  nextPostWord: z
    .object({ word: z.string().min(1).max(30), message: z.string().min(1).max(900) })
    .nullish()
    .catch(null),
});

/** Whether the owner already switched suggestions on or said Not now (the screen is skipped). */
export async function suggestionsDecided(db: ServiceClient, tenantId: string): Promise<boolean> {
  const { count, error } = await db
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("action", SUGGESTIONS_DECIDED);
  if (error) throw new Error(`audit_log suggestions lookup failed: ${error.message}`);
  return (count ?? 0) > 0;
}

/**
 * The word for the next post ("Comment WIN to enter", switched on in onboarding), until a post is
 * made after that choice. Null otherwise.
 */
export async function nextPostWord(
  db: ServiceClient,
  tenantId: string,
): Promise<{ word: string; message: string } | null> {
  const { data, error } = await db
    .from("audit_log")
    .select("details, created_at")
    .eq("tenant_id", tenantId)
    .eq("action", SUGGESTIONS_DECIDED)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  const word = detailsSchema.safeParse(data.details).data?.nextPostWord ?? null;
  if (!word) return null;
  const { count } = await db
    .from("posts")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .gt("created_at", data.created_at);
  return (count ?? 0) === 0 ? word : null;
}
