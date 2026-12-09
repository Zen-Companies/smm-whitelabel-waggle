"use server";

import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { getTenantFor } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import { getMailer } from "@/lib/email/mailer";
import { getSocialProvider } from "@/lib/social";
import { platformLabel } from "@/lib/social/platforms";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { FINISH_PLATFORMS, finishLinkUrl, firstNameOf } from "./connect-finish";
import { finishedOnComputer, finishEmail, makeFinishLink } from "./connect-finish-server";
import { reconcileConnectedAccounts } from "./connect-reconcile";

// "Finish on my computer" (board RPhoneConnectRescue, approved 9 Dec): the phone's two calls.
// Owners and Admins of the open business only (accounts.manage); input checked by zod. Ids only in
// logs and audit rows; the email address is never logged (rules 10, 11).

const sendSchema = z.object({
  platform: z.enum(FINISH_PLATFORMS),
  attemptId: z.string().uuid().nullish(),
});

export type SendFinishLinkResult =
  { ok: true; email: string } | { ok: false; error: "limit" | "failed" };

/**
 * Emails the signed-in owner's own login address a one-time, 30-minute link that finishes this
 * platform's connect on a computer. At most 3 an hour per login.
 */
export async function sendFinishLink(input: unknown): Promise<SendFinishLinkResult> {
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "failed" };
  const tenant = await getTenantFor("accounts.manage");
  if (!tenant) return { ok: false, error: "failed" };
  try {
    const user = await getCurrentUser();
    const email = user.email;
    if (!email || user.id !== tenant.userId) return { ok: false, error: "failed" };
    const db = getServiceClient();
    const { platform } = parsed.data;
    // The try it rescues, only if it's this business's own try for this platform.
    let attemptId: string | null = null;
    if (parsed.data.attemptId) {
      const { data: attempt } = await db
        .from("connect_attempts")
        .select("id")
        .eq("id", parsed.data.attemptId)
        .eq("tenant_id", tenant.id)
        .eq("platform", platform)
        .maybeSingle();
      attemptId = attempt?.id ?? null;
    }
    const now = new Date();
    const made = await makeFinishLink(db, {
      tenantId: tenant.id,
      userId: user.id,
      platform,
      attemptId,
      now,
    });
    if (!made.ok) return { ok: false, error: "limit" };
    const appUrl = process.env.APP_URL ?? "";
    await getMailer().send(
      finishEmail({
        to: email,
        firstName: firstNameOf(user.user_metadata),
        business: tenant.name,
        label: platformLabel(platform),
        url: finishLinkUrl(appUrl, made.token),
        linkId: made.linkId,
      }),
    );
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "connect_finish_link_sent",
      actor: user.id,
      details: { platform, linkId: made.linkId, attemptId },
    });
    return { ok: true, email };
  } catch (err) {
    Sentry.captureException(err, {
      tags: { area: "connect-finish" },
      extra: { tenantId: tenant.id },
    });
    return { ok: false, error: "failed" };
  }
}

const checkSchema = z.object({ platform: z.enum(FINISH_PLATFORMS) });

/**
 * The phone, waiting after "Check your email": is the platform connected now (asking Zernio at most
 * once every 15 s per business, in case the webhook got lost), and was it finished with the link?
 */
export async function checkFinishedElsewhere(
  input: unknown,
): Promise<{ connected: boolean; onComputer: boolean }> {
  const none = { connected: false, onComputer: false };
  const parsed = checkSchema.safeParse(input);
  if (!parsed.success) return none;
  const tenant = await getTenantFor("accounts.manage");
  if (!tenant) return none;
  const { platform } = parsed.data;
  const db = getServiceClient();
  const isIn = async () => {
    const { count } = await db
      .from("social_accounts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .eq("platform", platform)
      .eq("status", "active")
      .is("released_at", null);
    return (count ?? 0) > 0;
  };
  try {
    let connected = await isIn();
    if (
      !connected &&
      (await reconcileConnectedAccounts({ db, social: getSocialProvider }, tenant.id))
    ) {
      connected = await isIn();
    }
    if (!connected) return none;
    const onComputer = await finishedOnComputer(db, {
      tenantId: tenant.id,
      platform,
      now: new Date(),
    });
    return { connected, onComputer };
  } catch (err) {
    Sentry.captureException(err, {
      tags: { area: "connect-finish" },
      extra: { tenantId: tenant.id },
    });
    return none;
  }
}
