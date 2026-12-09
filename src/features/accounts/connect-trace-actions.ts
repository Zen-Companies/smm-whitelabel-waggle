"use server";

import * as Sentry from "@sentry/nextjs";
import { headers } from "next/headers";
import { getTenantFor } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import { parseConnectReturn } from "./connect-trace";
import { ownerReasonSchema, platformIdSchema } from "./connect-insight";
import {
  recordCameBack,
  recordConnectReturn,
  recordOwnerReason,
  traceQuietly,
} from "./connect-trace-store";

/**
 * Fix 1 (24 Nov): a page reached from a connect's sign-in reports the return, so every outcome
 * and Zernio's error fields are kept (connect_attempts). Only the open brand's own attempt is
 * touched; params are checked by zod (parseConnectReturn). Says nothing back: the page already
 * tells the owner what happened.
 */
export async function traceConnectReturn(
  params: Record<string, string>,
  always: boolean,
): Promise<void> {
  const ret = parseConnectReturn(params, always === true);
  if (!ret) return;
  await traceQuietly(async () => {
    const tenant = await getTenantFor("accounts.manage");
    if (!tenant) return;
    const userAgent = (await headers()).get("user-agent");
    await recordConnectReturn(getServiceClient(), {
      tenantId: tenant.id,
      userId: tenant.userId,
      ret,
      userAgent,
    });
  });
}

/**
 * Came back (8 Dec): the browser saw the Waggle page again after a connect tap. Records the first
 * come-back on the open brand's own latest try for that platform (nothing else is touched) and
 * says which try, so the Connect button can ask "What happened?". Null when there's nothing to ask.
 */
export async function reportConnectCameBack(
  platform: unknown,
): Promise<{ attemptId: string; platform: string; awayMs: number } | null> {
  const parsed = platformIdSchema.safeParse(platform);
  if (!parsed.success) return null;
  let result: { attemptId: string; platform: string; awayMs: number } | null = null;
  await traceQuietly(async () => {
    const tenant = await getTenantFor("accounts.manage");
    if (!tenant) return;
    const got = await recordCameBack(getServiceClient(), {
      tenantId: tenant.id,
      userId: tenant.userId,
      platform: parsed.data,
    });
    if (got) result = { ...got, platform: parsed.data };
  });
  return result;
}

/**
 * "What happened?" (8 Dec): the owner's answer on a try that didn't finish, checked by zod and
 * kept on the open brand's own try only, once. `ok` false: nothing saved (said in place).
 */
export async function giveConnectReason(input: unknown): Promise<{ ok: boolean }> {
  const parsed = ownerReasonSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const tenant = await getTenantFor("accounts.manage");
  if (!tenant) return { ok: false };
  try {
    const ok = await recordOwnerReason(getServiceClient(), {
      tenantId: tenant.id,
      userId: tenant.userId,
      answer: parsed.data,
    });
    return { ok };
  } catch (err) {
    Sentry.captureException(err, {
      tags: { area: "connect-trace" },
      extra: { tenantId: tenant.id },
    });
    return { ok: false };
  }
}
