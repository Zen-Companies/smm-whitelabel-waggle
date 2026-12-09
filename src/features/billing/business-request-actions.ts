"use server";

import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import { queueCrmEvent, queueQuietly } from "@/lib/crm";
import { createServerSupabase } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { businessRequestNote, businessRequestSchema } from "./business-request";

/** The same request twice within this long (a double tap) is kept once. */
const AGAIN_MS = 10 * 60 * 1000;

/**
 * Walter's 8a "Talk to us": the request is kept for our team (Staff → Customers), audited and sent
 * to HighLevel as the full event business_request with the answers as a note. The Owner only (the
 * plan page is theirs). They stay on Free while they wait.
 */
export async function sendBusinessRequest(input: {
  businessName: string;
  locations: string;
  reachBy: string;
  note?: string;
}): Promise<{ ok: true } | { error: string }> {
  const parsed = businessRequestSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  }
  const tenant = await getTenantFor("billing.view");
  if (!tenant) return { error: NOT_ALLOWED };
  const r = parsed.data;
  const supabase = await createServerSupabase();
  const since = new Date(Date.now() - AGAIN_MS).toISOString();
  const { data: recent } = await supabase
    .from("business_requests")
    .select("id")
    .eq("tenant_id", tenant.id)
    .eq("user_id", tenant.userId)
    .gte("created_at", since)
    .limit(1);
  if (recent?.length) return { ok: true };
  // The member's own client: RLS lets them add their own request for this business only.
  const { data: row, error } = await supabase
    .from("business_requests")
    .insert({
      tenant_id: tenant.id,
      organization_id: tenant.organizationId,
      user_id: tenant.userId,
      business_name: r.businessName,
      locations: r.locations,
      reach_by: r.reachBy,
      note: r.note,
    })
    .select("id")
    .single();
  if (error || !row) return { error: "Couldn’t send. Try again." };
  const db = getServiceClient();
  await writeAudit(db, {
    tenantId: tenant.id,
    action: "business_request_sent",
    actor: tenant.userId,
    details: { requestId: row.id, locations: r.locations, reachBy: r.reachBy },
  });
  await queueQuietly(() =>
    queueCrmEvent(db, {
      event: "business_request",
      userId: tenant.userId,
      orgId: tenant.organizationId,
      dedupeKey: `business_request:${row.id}`,
      details: { locations: r.locations, reach_by: r.reachBy },
      note: businessRequestNote(r),
    }),
  );
  return { ok: true };
}
