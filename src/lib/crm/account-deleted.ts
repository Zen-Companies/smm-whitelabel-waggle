// account_deleted (Walter, 30 Nov): the account is going away. Queued before anything is removed,
// with the person's email, name and business on the row, so it still reaches HighLevel after the
// login or the organization is gone (crm_events keeps the row; the sender reads them back).

import type { ServiceClient } from "@/lib/supabase/service";
import { CRM_MIN_GAP_MS } from "./catalog";
import { organizationOwners, queueCrmEvent } from "./queue";

/** What started it: the owner closed the organization, our team offboarded its last business, or a login deleted itself. */
export type AccountDeletedVia = "organization_closed" | "business_offboarded" | "login_deleted";

/**
 * Pure: the day the data is fully removed (YYYY-MM-DD): the latest 3-month purge of the
 * organization's offboarded businesses, or today when nothing is kept (no business, or a login
 * with nothing left behind).
 */
export function deletedOnDay(purgeAfters: (string | null)[], now: Date): string {
  const days = purgeAfters
    .map((v) => (v ? new Date(v) : null))
    .filter((d): d is Date => !!d && !Number.isNaN(d.getTime()))
    .map((d) => d.getTime());
  return new Date(days.length ? Math.max(...days) : now.getTime()).toISOString().slice(0, 10);
}

/** Pure: once per organization per closing (a restored and re-closed one is new). */
export function accountDeletedKey(
  via: AccountDeletedVia,
  orgId: string | null,
  deletedOn: string,
): string {
  return via === "login_deleted"
    ? "account_deleted:login"
    : `account_deleted:org:${orgId ?? "none"}:${deletedOn}`;
}

/**
 * Queues account_deleted for the organization's owners (or the given logins). Call it after the
 * soft delete is done and before any row it reads is removed.
 */
export async function queueAccountDeleted(
  db: ServiceClient,
  input: {
    orgId: string | null;
    via: AccountDeletedVia;
    /** Default: the organization's owners. */
    userIds?: string[];
    now?: Date;
  },
): Promise<void> {
  const now = input.now ?? new Date();
  // The organization may be gone already (a login's empty personal organization is deleted).
  const { data: org } = input.orgId
    ? await db.from("organizations").select("id").eq("id", input.orgId).maybeSingle()
    : { data: null };
  const orgId = org?.id ?? null;
  const { data: brands } = orgId
    ? await db
        .from("tenants")
        .select("name, purge_after, purged_at")
        .eq("organization_id", orgId)
        .order("created_at")
    : { data: [] as { name: string; purge_after: string | null; purged_at: string | null }[] };
  const deletedOn = deletedOnDay(
    (brands ?? []).filter((b) => !b.purged_at).map((b) => b.purge_after),
    now,
  );
  const business = brands?.[0]?.name ?? "";
  const users = input.userIds ?? (orgId ? await organizationOwners(db, orgId) : []);
  for (const userId of users) {
    const { data } = await db.auth.admin.getUserById(userId);
    const email = data.user?.email;
    if (!email) continue;
    const meta = data.user?.user_metadata as { full_name?: unknown } | undefined;
    const name = typeof meta?.full_name === "string" ? meta.full_name.trim() : "";
    await queueCrmEvent(db, {
      event: "account_deleted",
      userId,
      orgId,
      dedupeKey: accountDeletedKey(input.via, orgId, deletedOn),
      details: {
        via: input.via,
        deleted_on: deletedOn,
        business,
        contact_email: email,
        ...(name ? { contact_name: name } : {}),
      },
      // Walter's 30 s gap even when the login (and its sent rows) can't be looked up any more.
      notBefore: new Date(now.getTime() + CRM_MIN_GAP_MS),
    });
  }
}

/** A login that wasn't deleted after all: its queued account_deleted is taken back. */
export async function withdrawLoginDeleted(db: ServiceClient, userId: string): Promise<void> {
  await db
    .from("crm_events")
    .delete()
    .eq("dedupe_key", `${accountDeletedKey("login_deleted", null, "")}:${userId}`)
    .eq("status", "pending");
}
