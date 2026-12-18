import "server-only";
import { can, type OrgRole } from "@/features/orgs";
import { platformLabel } from "@/lib/social/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { idleNoticeCopy, noticeOpen } from "./idle";

/**
 * Free plan (decided 19 Nov): the note on top of Today after an idle disconnect, until dismissed
 * or every account is back. Only this brand's accounts (Reconnect connects to the open brand).
 * Null when there's nothing to say.
 */
export async function loadIdleNotice(tenant: {
  id: string;
  organizationId: string;
  role: OrgRole;
}) {
  const db = getServiceClient();
  const { data: state } = await db
    .from("org_idle")
    .select("disconnected_at, notice_dismissed_at, disconnected_account_ids")
    .eq("organization_id", tenant.organizationId)
    .maybeSingle();
  if (
    !state ||
    !noticeOpen({ disconnectedAt: state.disconnected_at, dismissedAt: state.notice_dismissed_at })
  ) {
    return null;
  }
  const ids = state.disconnected_account_ids;
  if (!ids.length) return null;
  const { data: accounts } = await db
    .from("social_accounts")
    .select("platform, username")
    .eq("tenant_id", tenant.id)
    .in("id", ids)
    .neq("status", "active")
    .order("created_at");
  if (!accounts?.length) return null;
  return {
    copy: idleNoticeCopy(
      accounts.map((a) => ({ platformLabel: platformLabel(a.platform), username: a.username })),
    ),
    /** Reconnect buttons, three at most. */
    platforms: [...new Set(accounts.map((a) => a.platform))].slice(0, 3),
    canConnect: can(tenant.role, "accounts.manage"),
    canUpgrade: can(tenant.role, "billing.view"),
  };
}
