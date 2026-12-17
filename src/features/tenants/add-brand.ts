import "server-only";
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { roomForAnotherBrand, upgradeLine } from "@/features/billing";
import { can, listMyOrgs } from "@/features/orgs";
import { mobileContext } from "@/lib/mobile/context";
import { getSocialProvider } from "@/lib/social";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { BRAND_NAME_MAX } from "./brand-pick";
import { getOpenOrg, openBrand } from "./brands";
import { ensureZernioProfile } from "./setup";

const nameSchema = z
  .string()
  .trim()
  .min(1, "Enter the name.")
  .max(BRAND_NAME_MAX, `Keep the name under ${BRAND_NAME_MAX} characters.`);

/**
 * Makes a brand (T47, T54): a new tenant in `orgId`'s organization (one of the user's, where they
 * are an Owner or Admin; the open one when none is named), with its own Zernio profile, then opens
 * it. The same name as a brand there is refused. The website's form (addBrand) and the phone app
 * call this: the app needs the ids back, to send them on later calls.
 */
export async function makeNamedBrand(input: {
  name: string;
  orgId?: string;
}): Promise<{ organizationId: string; brandId: string } | { error: string }> {
  const parsed = nameSchema.safeParse(input.name);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const name = parsed.data;

  const [user, org] = await Promise.all([
    getCurrentUser(),
    input.orgId
      ? listMyOrgs().then((orgs) => orgs.find((o) => o.id === input.orgId) ?? null)
      : getOpenOrg(),
  ]);
  if (!org || !can(org.role, "brands.add")) {
    return {
      error: `Only Owners and Admins of ${org?.name ?? "this organization"} can add brands.`,
    };
  }
  const db = getServiceClient();
  // The plan's brands (Staff → Plans). Off until billing ships.
  const room = await roomForAnotherBrand(db, org.id);
  if (!room.ok) {
    // The app sells nothing: no plan's name, and no way to a bigger one.
    if (mobileContext()) return { error: `${org.name} has no room for another brand.` };
    return {
      error: `${room.plan} includes ${room.limit === 1 ? "1 brand" : `${room.limit} brands`}, and ${org.name} has them all. ${upgradeLine("brands")} See Your plan.`,
    };
  }
  const { data, error } = await db.rpc("create_brand_in_org", {
    p_org: org.id,
    p_actor: user.id,
    p_name: name,
  });
  if (error || !data?.[0]) {
    Sentry.captureException(error ?? new Error("create_brand returned nothing"));
    return { error: "Couldn't add the brand. Try again in a moment." };
  }
  const { tenant_id: tenantId, created } = data[0];
  if (!created) {
    const { data: existing } = await db
      .from("tenants")
      .select("name")
      .eq("id", tenantId)
      .maybeSingle();
    const taken = `${org.name} already has a brand called ${existing?.name ?? name}.`;
    // The app has no brand menu.
    if (mobileContext()) return { error: `${taken} Use a different name.` };
    return { error: `${taken} Pick it from the brand menu, or use a different name.` };
  }

  // A Zernio failure doesn't block the brand: connecting an account links the profile later.
  try {
    await ensureZernioProfile({ db, social: getSocialProvider }, tenantId);
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId } });
  }
  await openBrand(tenantId);
  return { organizationId: org.id, brandId: tenantId };
}
