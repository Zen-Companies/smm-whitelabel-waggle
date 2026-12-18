import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import {
  can,
  isOrgRole,
  listMyOrgs,
  readOrgCookie,
  type Ability,
  type OrgRole,
} from "@/features/orgs";
import { requireBeta } from "@/features/beta";
import { mobileContext } from "@/lib/mobile/context";
import { createServerSupabase, getCurrentUser } from "@/lib/supabase/server";
import { pickNamedBrand, pickOpenBrand } from "./brand-pick";
import { getOpenOrg, readBrandCookie } from "./brands";
import { closedBrandFor, refuseNamedBrand } from "./closed";

export interface CurrentTenant {
  id: string;
  name: string;
  zernioProfileId: string | null;
  userId: string;
  organizationId: string;
  /** The user's role here (T55 checks abilities against it). */
  role: OrgRole;
}

/**
 * The open brand's row as getCurrentTenant picks it (no redirects). Cached per request. For the
 * phone app, which names what it has open: never another brand (refuseNamedBrand), and a failed
 * read is an error, not "no brands".
 */
const loadOpenBrand = cache(async () => {
  const user = await getCurrentUser();
  await requireBeta();
  const supabase = await createServerSupabase();
  const [{ data, error }, orgs, brandCookie, orgCookie] = await Promise.all([
    supabase
      .from("tenants")
      .select("id, name, zernio_profile_id, organization_id")
      .order("created_at")
      .order("id"),
    listMyOrgs(),
    readBrandCookie(),
    readOrgCookie(),
  ]);
  const mobile = mobileContext() !== null;
  if (error && mobile) throw new Error(`brands lookup failed: ${error.message}`);
  const open = (mobile ? pickNamedBrand : pickOpenBrand)(
    data ?? [],
    orgs.map((o) => o.id),
    brandCookie,
    orgCookie,
  );
  if (!open) return refuseNamedBrand(user.id, brandCookie);
  return { user, tenant: open.brand, brandCookie };
});

/**
 * The organization of the brand the dashboard would open, or null when there's none (no
 * redirect): the dashboard's gate before the card asks it first (/plan only, 1 Dec).
 */
export async function openBrandOrgId(): Promise<string | null> {
  return (await loadOpenBrand()).tenant?.organization_id ?? null;
}

/**
 * The organization and brand that would open (no redirect when there's no brand), so the phone
 * app's endpoint can refuse when they aren't the ones the app has open. An organization with no
 * brands yet opens with a null brand.
 */
export async function openBrandIds(): Promise<{ orgId: string | null; brandId: string | null }> {
  const { tenant } = await loadOpenBrand();
  if (tenant) return { orgId: tenant.organization_id, brandId: tenant.id };
  return { orgId: (await getOpenOrg())?.id ?? null, brandId: null };
}

/**
 * The open brand (T47, T54): within the open organization (organization cookie, if it is one of
 * the user's), the brand in the brand cookie, else that organization's first. Tenants are read
 * through RLS, so a cookie can't open someone else's. Every dashboard query filters on this id,
 * which keeps one brand's data out of another's pages. No brand to open (a new login, or an
 * organization with no brands yet) → /welcome, "Add your first brand". Cached per request.
 */
export const getCurrentTenant = cache(async (): Promise<CurrentTenant> => {
  const { user, tenant, brandCookie } = await loadOpenBrand();
  const supabase = await createServerSupabase();
  // T21: the open brand (or the only one) was offboarded: say so instead of switching silently.
  if (!tenant || (brandCookie && tenant.id !== brandCookie)) {
    const closed = await closedBrandFor(user.id, brandCookie);
    if (closed && (!tenant || closed.id === brandCookie)) redirect("/brands/closed");
  }
  if (!tenant || !tenant.organization_id) redirect("/connect");

  const { data: member, error } = await supabase
    .from("tenant_members")
    .select("role")
    .eq("tenant_id", tenant.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error && mobileContext()) throw new Error(`role lookup failed: ${error.message}`);
  if (!member || !isOrgRole(member.role)) redirect("/connect");

  return {
    id: tenant.id,
    name: tenant.name,
    zernioProfileId: tenant.zernio_profile_id,
    userId: user.id,
    organizationId: tenant.organization_id,
    role: member.role,
  };
});

/** What a Server Action answers when the user's role can't do it (T55). */
export const NOT_ALLOWED = "Your role here can't do that. Ask an Owner or Admin.";

/**
 * The open brand, if the user's role there allows `ability` (T55); else null. Every Server
 * Action that changes something calls this: an action is reachable without its button.
 */
export async function getTenantFor(ability: Ability): Promise<CurrentTenant | null> {
  const tenant = await getCurrentTenant();
  return can(tenant.role, ability) ? tenant : null;
}
