import "server-only";
import { cookies } from "next/headers";
import { writeAudit } from "@/lib/audit";
import { getSocialProvider } from "@/lib/social";
import type { SocialProvider } from "@/lib/social/types";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  markTaken,
  PICK_WINDOW_MS,
  validPick,
  type OtherBusiness,
  type PickCookie,
  type PickerPage,
} from "./facebook-page";
import { seal, unseal } from "./facebook-page-seal";

// The Facebook picker's server side (board "One Facebook Page per business", approved 8 Dec).

/** Encrypted, http-only, 10 minutes: the sign-in token never sits in an address or a log. */
export const PICK_COOKIE = "waggle_fb_pick";

export const pickCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  maxAge: PICK_WINDOW_MS / 1000,
  path: "/connect/facebook",
};

/** A server-only secret every environment already has (see facebook-page-seal.ts). */
function cookieSecret(): string {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("SUPABASE_SERVICE_ROLE_KEY must be set");
  return secret;
}

export const sealPick = (p: PickCookie): string => seal(p, cookieSecret());

/** The picker's cookie for this brand, or null (missing, changed, expired, another brand). */
export async function readPick(tenantId: string): Promise<PickCookie | null> {
  const raw = (await cookies()).get(PICK_COOKIE)?.value;
  return validPick(unseal(raw, cookieSecret()), tenantId, Date.now());
}

export async function clearPick(): Promise<void> {
  (await cookies()).set(PICK_COOKIE, "", { ...pickCookieOptions, maxAge: 0 });
}

/**
 * The organization's other businesses with the Facebook Pages active on them. Zernio's account
 * list gives each account's Page id (`platformUserId`); only accounts Waggle holds as active count.
 */
export async function otherBusinesses(
  deps: { db: ServiceClient; social?: () => SocialProvider },
  tenant: { id: string; organizationId: string },
  signal?: AbortSignal,
): Promise<OtherBusiness[]> {
  const { db } = deps;
  const social = deps.social ?? getSocialProvider;
  const { data: tenants } = await db
    .from("tenants")
    .select("id, name, zernio_profile_id")
    .eq("organization_id", tenant.organizationId)
    .neq("id", tenant.id)
    .is("offboarded_at", null);
  const withProfile = (tenants ?? []).filter((t) => !!t.zernio_profile_id);
  if (withProfile.length === 0) return [];
  const { data: rows } = await db
    .from("social_accounts")
    .select("tenant_id, zernio_account_id")
    .in(
      "tenant_id",
      withProfile.map((t) => t.id),
    )
    .eq("platform", "facebook")
    .eq("status", "active");
  const active = new Map<string, Set<string>>();
  for (const r of rows ?? []) {
    const set = active.get(r.tenant_id) ?? new Set<string>();
    set.add(r.zernio_account_id);
    active.set(r.tenant_id, set);
  }
  const holders = withProfile.filter((t) => active.has(t.id));
  return Promise.all(
    holders.map(async (t): Promise<OtherBusiness> => {
      const accounts = await social().listFacebookAccounts({
        profileId: t.zernio_profile_id!,
        signal,
      });
      const mine = accounts.filter((a) => active.get(t.id)!.has(a.accountId));
      return {
        name: t.name,
        pageIds: mine.flatMap((a) => (a.pageId ? [a.pageId] : [])),
        pageNamesWithoutId: mine.flatMap((a) => (!a.pageId && a.name ? [a.name] : [])),
      };
    }),
  );
}

/** The Pages Facebook allowed, each marked when it's already on another business. */
export async function loadPickerPages(
  deps: { db: ServiceClient; social?: () => SocialProvider },
  tenant: { id: string; organizationId: string },
  pick: Pick<PickCookie, "profileId" | "tempToken" | "connectToken">,
): Promise<{ pages: PickerPage[]; truncated: boolean }> {
  const social = deps.social ?? getSocialProvider;
  const signal = AbortSignal.timeout(20_000);
  const [listed, others] = await Promise.all([
    social().listFacebookPages({
      profileId: pick.profileId,
      tempToken: pick.tempToken,
      connectToken: pick.connectToken,
      signal,
    }),
    otherBusinesses(deps, tenant, signal),
  ]);
  return { pages: markTaken(listed.pages, others), truncated: listed.truncated };
}

/**
 * Connects the one Page picked and audits it (ids only: never a token). Throws what Zernio
 * answered; the failure is audited too.
 */
export async function connectPickedPage(
  deps: { db: ServiceClient; social?: () => SocialProvider },
  input: { tenantId: string; userId: string; pick: PickCookie; pageId: string; auto: boolean },
): Promise<{ accountId: string; username: string | null }> {
  const social = deps.social ?? getSocialProvider;
  const { pick, pageId } = input;
  try {
    const account = await social().selectFacebookPage({
      profileId: pick.profileId,
      pageId,
      tempToken: pick.tempToken,
      connectToken: pick.connectToken,
      userProfile: pick.userProfile,
      signal: AbortSignal.timeout(30_000),
    });
    await writeAudit(deps.db, {
      tenantId: input.tenantId,
      action: "account_connect_page_picked",
      actor: input.userId,
      details: {
        platform: "facebook",
        pageId,
        zernioAccountId: account.accountId,
        auto: input.auto,
      },
    });
    return { accountId: account.accountId, username: account.username };
  } catch (error) {
    const status =
      error && typeof error === "object" && "details" in error
        ? ((error as { details?: { status?: number } }).details?.status ?? null)
        : null;
    await writeAudit(deps.db, {
      tenantId: input.tenantId,
      action: "account_connect_page_failed",
      actor: input.userId,
      details: { platform: "facebook", pageId, auto: input.auto, status },
    }).catch(() => undefined);
    throw error;
  }
}
