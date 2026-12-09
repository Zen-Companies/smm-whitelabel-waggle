"use server";

import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import {
  carryOnWithComments,
  checkMessagesAgain,
  kickCatchUp,
  loadCatchUpProgress,
} from "@/features/catch-up";
import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";

// Onboarding fix 4 (board "Fix 4", approved 4 Dec): "We couldn't read your messages". Check again
// asks Zernio (through SocialProvider) whether Instagram's message access is on now; when it is,
// the same read carries on with the last 30 days of messages. Carry on with comments only lets the
// sort go on. Owner or Admin (accounts.manage); audited in the catch-up feature (ids only).

export type CheckAgainState = { state: "off" | "started" } | { error: string };

export async function checkMessagesAgainAction(): Promise<CheckAgainState> {
  const tenant = await getTenantFor("accounts.manage");
  if (!tenant) return { error: NOT_ALLOWED };
  const db = getServiceClient();
  try {
    const p = await loadCatchUpProgress(db, tenant.id);
    if (!p) return { error: "Connect your account first." };
    const r = await checkMessagesAgain(
      { db, social: getSocialProvider },
      { tenantId: tenant.id, catchUpId: p.catchUpId, actor: tenant.userId },
    );
    if (r === "off") return { state: "off" };
    if (r === "started") kickCatchUp(tenant.id);
    revalidatePath("/setup");
    return { state: "started" };
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId: tenant.id, step: "messages_check" } });
    return { error: "Waggle couldn’t check just now. Try again in a minute." };
  }
}

export async function carryOnWithCommentsAction(): Promise<{ error?: string }> {
  const tenant = await getTenantFor("accounts.manage");
  if (!tenant) return { error: NOT_ALLOWED };
  const db = getServiceClient();
  try {
    const p = await loadCatchUpProgress(db, tenant.id);
    if (p) {
      await carryOnWithComments(db, {
        tenantId: tenant.id,
        catchUpId: p.catchUpId,
        actor: tenant.userId,
      });
    }
    revalidatePath("/setup");
    return {};
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId: tenant.id, step: "comments_only" } });
    return { error: "Couldn’t save. Try again." };
  }
}
