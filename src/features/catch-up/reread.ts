import type { ServiceClient } from "@/lib/supabase/service";
import { catchUpAccountKeys } from "./reveal-rules";
import type { PastRead } from "./reread-rules";

// Onboarding fix 6: the earlier reads of a real account (its account_key, or Zernio's account
// id), with where they happened, for the read-again rule (reread-rules.ts) and the screen.

export interface PastReadAt extends PastRead {
  tenantId: string;
  socialAccountId: string | null;
  organizationId: string | null;
  businessName: string;
}

/**
 * Every catch-up of the same real account except the ones on `exceptSocialAccountId` (this
 * Waggle row's own read), superseded ones included (they count for the 30 days and say where).
 */
export async function loadPastReads(
  db: ServiceClient,
  input: {
    platform: string;
    username: string | null;
    zernioAccountId: string;
    exceptSocialAccountId?: string;
  },
): Promise<PastReadAt[]> {
  const keys = catchUpAccountKeys(input);
  const cols = "id, tenant_id, social_account_id, created_at, stage, attempts, reread";
  const [byKey, byId] = await Promise.all([
    db.from("catch_ups").select(cols).in("account_key", keys.all).limit(50),
    db
      .from("catch_ups")
      .select(cols)
      .eq("zernio_account_id", input.zernioAccountId)
      .eq("platform", input.platform)
      .limit(50),
  ]);
  for (const r of [byKey, byId]) {
    if (r.error) throw new Error(`catch_ups history lookup failed: ${r.error.message}`);
  }
  const rows = new Map<string, NonNullable<typeof byKey.data>[number]>();
  for (const r of [...(byKey.data ?? []), ...(byId.data ?? [])]) {
    if (input.exceptSocialAccountId && r.social_account_id === input.exceptSocialAccountId) {
      continue;
    }
    rows.set(r.id, r);
  }
  if (!rows.size) return [];
  const tenantIds = [...new Set([...rows.values()].map((r) => r.tenant_id))];
  const { data: tenants, error } = await db
    .from("tenants")
    .select("id, name, organization_id, offboarded_at, purged_at")
    .in("id", tenantIds);
  if (error) throw new Error(`catch_ups history tenants failed: ${error.message}`);
  const orgIds = [
    ...new Set((tenants ?? []).map((t) => t.organization_id).filter((o): o is string => !!o)),
  ];
  const { data: orgs } = orgIds.length
    ? await db.from("organizations").select("id, closed_at").in("id", orgIds)
    : { data: [] as { id: string; closed_at: string | null }[] };
  const closed = new Set((orgs ?? []).filter((o) => o.closed_at).map((o) => o.id));
  const byTenant = new Map((tenants ?? []).map((t) => [t.id, t]));
  return [...rows.values()].map((r) => {
    const t = byTenant.get(r.tenant_id);
    return {
      id: r.id,
      createdAt: r.created_at,
      reread: r.reread,
      stage: r.stage,
      attempts: r.attempts,
      businessGone:
        !t ||
        !!t.offboarded_at ||
        !!t.purged_at ||
        (!!t.organization_id && closed.has(t.organization_id)),
      tenantId: r.tenant_id,
      socialAccountId: r.social_account_id,
      organizationId: t?.organization_id ?? null,
      businessName: t?.name ?? "",
    };
  });
}
