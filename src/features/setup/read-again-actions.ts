"use server";

import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { kickCatchUp, rereadDecision, shortDate, startCatchUp } from "@/features/catch-up";
import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { loadTenantAiSpend } from "@/lib/llm/spend";
import { getServiceClient } from "@/lib/supabase/service";
import { loadReadBeforeAccount } from "./setup-data";

// Onboarding fix 6 (board "Fix 6", approved 4 Dec; the owner chose "give users the option"):
// "Read the last 30 days again" on setup's "Waggle already read this account's last 30 days".
// The owner (or an Admin: accounts.manage) may do it once per real account every 30 days; never
// past this month's AI allowance. A new catch-up for this business (startCatchUp audits
// catch_up_started and catch_up_reread, ids only). No staff button.

export async function readAgainAction(): Promise<{ error?: string }> {
  const tenant = await getTenantFor("accounts.manage");
  if (!tenant) return { error: NOT_ALLOWED };
  const db = getServiceClient();
  const now = new Date();
  try {
    const found = await loadReadBeforeAccount(db, tenant.id, now);
    if (!found) {
      // Already reading (a second tap, or another tab): the page shows it.
      revalidatePath("/setup");
      return {};
    }
    const decision = rereadDecision(found.past, now);
    if (decision.kind === "wait") {
      return { error: `You can read the last 30 days again on ${shortDate(decision.until)}.` };
    }
    const spend = await loadTenantAiSpend(db, tenant.id, now);
    if (spend.level === "reached") {
      return {
        error: "This month’s AI allowance is used up, so Waggle can’t read it again right now.",
      };
    }
    const { account } = found;
    const started = await startCatchUp(db, {
      tenantId: tenant.id,
      socialAccountId: account.id,
      platform: account.platform,
      zernioAccountId: account.zernio_account_id,
      username: account.username,
      reread: "owner",
      actor: tenant.userId,
      now,
    });
    if (!started) return { error: "Waggle couldn’t start reading it. Try again." };
    kickCatchUp(tenant.id);
    revalidatePath("/setup");
    return {};
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId: tenant.id, step: "read_again" } });
    return { error: "Waggle couldn’t start reading it. Try again." };
  }
}
