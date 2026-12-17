import "server-only";
import * as Sentry from "@sentry/nextjs";
import { redirect } from "next/navigation";
import { can } from "@/features/orgs";
import { ensureZernioProfile, getOpenOrg, openBrand } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import { getSocialProvider } from "@/lib/social";
import { createServerSupabase, getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { PENDING_BRAND_NAME } from "./brand-name";

/**
 * The organization's first business, made on the first Connect (or "Set up with your AI anyway"):
 * "My business", named later. Returns its id, or null when the organization already has one.
 */
export async function makeFirstBrand(opts: { zernio: boolean }): Promise<string | null> {
  const [user, org] = await Promise.all([getCurrentUser(), getOpenOrg()]);
  if (!org || !can(org.role, "brands.add")) redirect("/connect");
  const supabase = await createServerSupabase();
  const { data: brands } = await supabase
    .from("tenants")
    .select("id")
    .eq("organization_id", org.id)
    .limit(1);
  if (brands?.length) return null;
  const db = getServiceClient();
  const { data, error } = await db.rpc("create_brand_in_org", {
    p_org: org.id,
    p_actor: user.id,
    p_name: PENDING_BRAND_NAME,
  });
  const tenantId = data?.[0]?.tenant_id;
  if (error || !tenantId) {
    Sentry.captureException(error ?? new Error("create_brand returned nothing"));
    redirect("/connect?connect_error=unavailable");
  }
  await db.from("tenants").update({ name_pending: true }).eq("id", tenantId);
  await writeAudit(db, {
    tenantId,
    action: "brand_created_for_connect",
    actor: user.id,
    details: { organizationId: org.id, ...(opts.zernio ? {} : { for: "ai_setup" }) },
  });
  if (opts.zernio) {
    try {
      await ensureZernioProfile({ db, social: getSocialProvider }, tenantId);
    } catch (e) {
      // connectAccount links the profile again.
      Sentry.captureException(e, { extra: { tenantId } });
    }
  }
  await openBrand(tenantId);
  return tenantId;
}
