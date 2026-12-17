import "server-only";
import { cookies } from "next/headers";
import {
  chooseOpenOrg,
  listMyOrgs,
  readOrgCookie,
  setOrgCookie,
  type OrgSummary,
} from "@/features/orgs";
import { mobileContext } from "@/lib/mobile/context";
import { pictureUrl } from "@/lib/pictures";
import { requireBeta } from "@/features/beta";
import { createServerSupabase, getCurrentUser } from "@/lib/supabase/server";
import { brandPicturePath } from "./brand-picture";
import {
  BRAND_COOKIE,
  BRAND_COOKIE_MAX_AGE,
  brandInitials,
  brandTint,
  sectionPath,
  type BRAND_TINTS,
} from "./brand-pick";
import { refuseNamedBrand } from "./closed";

export interface BrandSummary {
  id: string;
  name: string;
  organizationId: string | null;
  /** T57: the brand's picture (account copy or upload), else null for initials. */
  pictureUrl: string | null;
  initials: string;
  tint: (typeof BRAND_TINTS)[number];
  accounts: { platform: string; username: string | null }[];
  /** Items waiting for the owner in this brand (the inbox's For you). */
  needsYou: number;
}

/**
 * The signed-in user's brands for the brand menu (T47), oldest first, read through RLS. The
 * caller passes which statuses count as "needs you" (the approvals feature owns that list).
 */
export async function listBrands(needsYouStatuses: readonly string[]): Promise<BrandSummary[]> {
  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("tenants")
    .select(
      "id, name, organization_id, picture_source, picture_path, picture_account_id, social_accounts(id, platform, username, status, picture_path)",
    )
    .order("created_at")
    .order("id");
  const tenants = data ?? [];
  const counts = await Promise.all(
    tenants.map(async (t) => {
      const { count } = await supabase
        .from("inbound_items")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", t.id)
        .in("status", [...needsYouStatuses]);
      return count ?? 0;
    }),
  );
  return tenants.map((t, i) => ({
    id: t.id,
    name: t.name,
    organizationId: t.organization_id,
    pictureUrl: pictureUrl(brandPicturePath(t, t.social_accounts ?? [])),
    initials: brandInitials(t.name),
    tint: brandTint(t.id),
    accounts: (t.social_accounts ?? [])
      .filter((a) => a.status !== "disconnected")
      .map((a) => ({ platform: a.platform, username: a.username })),
    needsYou: counts[i],
  }));
}

/** The brand chosen in this browser, or by the phone app. Unchecked: match it to the user's. */
export async function readBrandCookie(): Promise<string | undefined> {
  const mobile = mobileContext();
  if (mobile) return mobile.brandId;
  return (await cookies()).get(BRAND_COOKIE)?.value;
}

/**
 * Opens a brand for this browser. Only call it with a tenant id checked against the user. The
 * phone app keeps its own choice: there it is open for the rest of this request, with no cookie.
 */
export async function setBrandCookie(tenantId: string): Promise<void> {
  const mobile = mobileContext();
  if (mobile) {
    mobile.brandId = tenantId;
    return;
  }
  const store = await cookies();
  store.set(BRAND_COOKIE, tenantId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: BRAND_COOKIE_MAX_AGE,
  });
}

/**
 * Opens a brand and its organization for this browser, if the signed-in user can see the brand
 * (RLS hides any other). False when they can't; nothing changes then.
 */
export async function openBrand(tenantId: string): Promise<boolean> {
  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("tenants")
    .select("id, organization_id")
    .eq("id", tenantId)
    .maybeSingle();
  if (!data) return false;
  // The organization first: on the phone, opening one closes the brand open before (setOrgCookie).
  if (data.organization_id) await setOrgCookie(data.organization_id);
  await setBrandCookie(tenantId);
  return true;
}

/**
 * Opens a brand and its organization for this browser when RLS can't be asked yet (the session was
 * made in this same request: "Finish on my computer", 9 Dec). Only call it after checking on the
 * server, with the service role, that this login is a member of the brand.
 */
export async function openCheckedBrand(
  tenantId: string,
  organizationId: string | null,
): Promise<void> {
  if (organizationId) await setOrgCookie(organizationId);
  await setBrandCookie(tenantId);
}

/**
 * The organization the user is working in (T54), also on pages without an open brand
 * (/welcome): the organization cookie's, else the open brand's, else their personal one. The phone
 * app gets the one it named (or its brand's) or is refused, never another.
 */
export async function getOpenOrg(): Promise<OrgSummary | null> {
  await requireBeta();
  const [orgs, orgCookie, brandCookie] = await Promise.all([
    listMyOrgs(),
    readOrgCookie(),
    readBrandCookie(),
  ]);
  let brandOrg: string | null = null;
  if (!orgs.some((o) => o.id === orgCookie) && brandCookie) {
    const supabase = await createServerSupabase();
    const { data, error } = await supabase
      .from("tenants")
      .select("organization_id")
      .eq("id", brandCookie)
      .maybeSingle();
    if (error && mobileContext()) throw new Error(`brand lookup failed: ${error.message}`);
    brandOrg = data?.organization_id ?? null;
  }
  const open = chooseOpenOrg(orgs, orgCookie, brandOrg);
  if (mobileContext() && (orgCookie || brandCookie)) {
    if (!open || open.id !== (orgCookie ?? brandOrg)) {
      const { id } = await getCurrentUser();
      return refuseNamedBrand(id, brandCookie);
    }
  }
  return open;
}

const ITEM_PATH = /^\/inbox\/items\/[0-9a-f-]{36}$/;

/**
 * `/brands/switch?to=<tenant>&next=<path>`: opens the brand if it is the user's, then returns
 * where to go. Only an inbox item path or a section path is followed.
 */
export async function openBrandFromLink(to: string | null, next: string | null): Promise<string> {
  const target = next && ITEM_PATH.test(next) ? next : sectionPath(next);
  if (to && /^[0-9a-f-]{36}$/.test(to)) await openBrand(to);
  return target;
}
