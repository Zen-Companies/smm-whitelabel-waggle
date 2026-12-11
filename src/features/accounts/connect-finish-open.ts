import "server-only";
import * as Sentry from "@sentry/nextjs";
import { can, isOrgRole } from "@/features/orgs";
import { openCheckedBrand } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import { createServerSupabase } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { FINISH_ENDED_PATH, finishLanding, type FinishEnded } from "./connect-finish";
import { peekFinishLink, redeemFinishLink, type FinishLink } from "./connect-finish-server";

// "Finish on my computer" (approved 9 Dec): opening the emailed link on a computer. A valid link
// for an Owner or Admin who still has the business is used up first (once, 30 minutes), then that
// login is signed in on this browser: a magic-link token made on the server for its email and
// verified at once, so Supabase sets the session cookies and its token never leaves the server
// (the same way as the in-app sign-in link, Fix 8). Already signed in as that login: no new
// sign-in. Signed in as someone else: nothing changes and the link still works after signing out.
// Then Connect for that business, with the platform ready. Tokens are never logged.

const ended = (why: FinishEnded) => `${FINISH_ENDED_PATH}?why=${why}`;

/** The business still there and this login still allowed to connect its accounts. */
async function stillAllowed(link: FinishLink) {
  const db = getServiceClient();
  const [{ data: tenant }, { data: member }] = await Promise.all([
    db
      .from("tenants")
      .select("organization_id, setup_done_at, offboarded_at")
      .eq("id", link.tenantId)
      .maybeSingle(),
    db
      .from("tenant_members")
      .select("role")
      .eq("tenant_id", link.tenantId)
      .eq("user_id", link.userId)
      .maybeSingle(),
  ]);
  if (!tenant || tenant.offboarded_at || !member || !isOrgRole(member.role)) return null;
  if (!can(member.role, "accounts.manage")) return null;
  return tenant;
}

/** Where to send the browser that opened `/connect/finish?t=…`. */
export async function openFinishLink(token: unknown, now: Date = new Date()): Promise<string> {
  const db = getServiceClient();
  try {
    const peek = await peekFinishLink(db, token, now);
    if (!peek) return ended("expired");
    const supabase = await createServerSupabase();
    const {
      data: { user: current },
    } = await supabase.auth.getUser();
    // Never switch logins silently: someone else signed in here sees why, and the link is kept.
    if (current && current.id !== peek.userId) return ended("other-login");
    const tenant = await stillAllowed(peek);
    if (!tenant) return ended("expired");

    const link = await redeemFinishLink(db, token, now);
    if (!link || link.id !== peek.id) return ended("expired");

    if (!current) {
      const { data: found } = await db.auth.admin.getUserById(link.userId);
      const email = found.user?.email;
      if (!email) return ended("expired");
      const { data: made, error: linkError } = await db.auth.admin.generateLink({
        type: "magiclink",
        email,
      });
      if (linkError || !made.properties?.hashed_token) return ended("expired");
      const { data, error } = await supabase.auth.verifyOtp({
        token_hash: made.properties.hashed_token,
        type: "magiclink",
      });
      if (error || !data.user || data.user.id !== link.userId) {
        await supabase.auth.signOut();
        return ended("expired");
      }
    }

    await openCheckedBrand(link.tenantId, tenant.organization_id);
    const { count } = await db
      .from("social_accounts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", link.tenantId)
      .eq("status", "active")
      .is("released_at", null);
    await writeAudit(db, {
      tenantId: link.tenantId,
      action: "connect_finish_link_used",
      actor: link.userId,
      details: {
        platform: link.platform,
        linkId: link.id,
        attemptId: link.attemptId,
        signedIn: !current,
      },
    });
    return finishLanding(link.platform, {
      setupDone: !!tenant.setup_done_at,
      hasAccounts: (count ?? 0) > 0,
    });
  } catch (e) {
    Sentry.captureException(e, { extra: { step: "connect_finish_link" } });
    return ended("expired");
  }
}
