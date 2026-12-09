import { writeAudit } from "@/lib/audit";
import { isDmAccessMissing, type SocialProvider } from "@/lib/social/types";
import type { ServiceClient } from "@/lib/supabase/service";

// Onboarding fix 4 (board "Fix 4 · We couldn't read your messages", approved 4 Dec). A read that
// had Instagram's message access off: Check again asks Zernio again (through SocialProvider, the
// same call the read uses: listConversations throws DM_ACCESS_MISSING while access is off), and
// when it's on, the same read carries on with the last 30 days of messages (stage back to "dms",
// its DM window counted from now: one read per account, continued, never a second one). Carry on
// with comments only lets the sort go on without them. Audited, ids only.

const CHECK_TIMEOUT_MS = 15_000;

export type MessagesCheck = "off" | "started" | "not_needed";

async function missingRead(db: ServiceClient, tenantId: string, catchUpId: string) {
  const { data, error } = await db
    .from("catch_ups")
    .select("id, social_account_id, dm_access_missing")
    .eq("id", catchUpId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(`catch_ups lookup failed: ${error.message}`);
  return data;
}

/**
 * Check again: "off" while Instagram still keeps the messages private; "started" when access is
 * on and the messages read began; "not_needed" when the read isn't missing its messages (any
 * more): a second tap, or another tab.
 */
export async function checkMessagesAgain(
  deps: { db: ServiceClient; social: () => SocialProvider },
  input: { tenantId: string; catchUpId: string; actor: string; now?: Date },
): Promise<MessagesCheck> {
  const { db } = deps;
  const now = input.now ?? new Date();
  const row = await missingRead(db, input.tenantId, input.catchUpId);
  if (!row?.dm_access_missing || !row.social_account_id) return "not_needed";
  const { data: account } = await db
    .from("social_accounts")
    .select("id, zernio_account_id, status")
    .eq("id", row.social_account_id)
    .eq("tenant_id", input.tenantId)
    .maybeSingle();
  if (!account || account.status !== "active") return "not_needed";

  try {
    await deps.social().listConversations({
      accountId: account.zernio_account_id,
      limit: 1,
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
  } catch (err) {
    if (!isDmAccessMissing(err)) throw err;
    await writeAudit(db, {
      tenantId: input.tenantId,
      action: "catch_up_messages_checked",
      actor: input.actor,
      details: { catchUpId: row.id, accountId: account.id, on: false },
    });
    return "off";
  }

  // Only while it's still missing its messages: two taps start one messages read.
  const { data: started, error } = await db
    .from("catch_ups")
    .update({
      stage: "dms",
      dm_offset: 0,
      dm_access_missing: false,
      dms_reread_at: now.toISOString(),
      comments_only_at: null,
      next_run_at: now.toISOString(),
      read_at: null,
      sorted_at: null,
      finished_at: null,
      attempts: 0,
      locked_at: null,
    })
    .eq("id", row.id)
    .eq("dm_access_missing", true)
    .select("id");
  if (error) throw new Error(`catch_ups messages read failed: ${error.message}`);
  if (!started?.length) return "not_needed";
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "catch_up_messages_reread",
    actor: input.actor,
    details: { catchUpId: row.id, accountId: account.id },
  });
  return "started";
}

/** Carry on with comments only: the sort goes on without the messages. */
export async function carryOnWithComments(
  db: ServiceClient,
  input: { tenantId: string; catchUpId: string; actor: string; now?: Date },
): Promise<boolean> {
  const now = input.now ?? new Date();
  const { data, error } = await db
    .from("catch_ups")
    .update({ comments_only_at: now.toISOString() })
    .eq("id", input.catchUpId)
    .eq("tenant_id", input.tenantId)
    .eq("dm_access_missing", true)
    .is("comments_only_at", null)
    .select("id");
  if (error) throw new Error(`catch_ups comments only failed: ${error.message}`);
  if (!data?.length) return false;
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "catch_up_comments_only",
    actor: input.actor,
    details: { catchUpId: input.catchUpId },
  });
  return true;
}
