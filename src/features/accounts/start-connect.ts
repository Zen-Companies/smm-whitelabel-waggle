"use server";

import * as Sentry from "@sentry/nextjs";
import { headers } from "next/headers";
import { roomForAnotherAccount } from "@/features/billing";
import { limitPopupHref } from "./free-full";
import { loadPlatformStatuses, recordSignin, statusOf } from "@/features/platforms";
import { ensureZernioProfile, getTenantFor, makeSignInHandoff } from "@/features/tenants";
import type { HandoffPlatform } from "@/features/auth";
import { writeAudit } from "@/lib/audit";
import { mobileContext } from "@/lib/mobile/context";
import { queueForOwners, queueQuietly } from "@/lib/crm";
import { getSocialProvider } from "@/lib/social";
import { isConnectable, type PlatformId } from "@/lib/social/platforms";
import { isIntegrationKind, SocialProviderError, type IntegrationKind } from "@/lib/social/types";
import { getServiceClient } from "@/lib/supabase/service";
import { appReturnHref } from "./connect-app-return";
import { connectBanner, connectionLabel } from "./connect-banner";
import { notInApp } from "./connect-in-app";
import { CONNECT_BACK_TTL_MS, connectBackHref, usesConnectBack } from "./connect-back";
import { needsConnectNote, opensWelcome } from "./connect-note";
import {
  connectReturnHref,
  DEFAULT_RETURN,
  firstConnectHref,
  safeReturnPath,
  withParams,
} from "./connect-return";
import { connectStartDetails } from "./connect-start-details";
import { recordConnectStart, traceQuietly } from "./connect-trace-store";
import { facebookReturnHref, usesOwnPicker } from "./facebook-page";
import { isFirstAccount } from "./first-account";

// Connecting without losing your place (design "Your plan next to your profile, and connecting
// in a new tab", approved 18 Nov). Connect asks for Zernio's link without reloading the page.
// When the link opens our welcome page, the browser goes there as before. When it opens the
// partner's own page, the "Before you connect" note opens in place; Continue asks again for a
// link that comes back to /connect/done, and opens it in a new tab.
// 20 Nov: what stopped a connect is said right under its button, and the sign-in comes back to
// the page it started from (the brand's first account: setup step 2).
// 18 Dec: from the phone app, the sign-in opens in a window with no Waggle login, so it always
// comes back to one page that needs none (connect-app-return.ts).

/** X connects through the same sign-in once Staff → Platforms makes it Available (18 Nov). */
const SIGNIN_LATER: readonly string[] = ["twitter"];

export type StartConnect =
  /** Go there in this tab now (our welcome page). */
  | { kind: "go"; url: string }
  /** Show the note first; Continue calls again with mode "tab". */
  | { kind: "note" }
  /** The link for the new tab; `after` is where this tab goes once it's done (first account). */
  | { kind: "open"; url: string; after: string | null }
  /** Already connected (an ads connection Zernio already had). */
  | { kind: "connected" }
  /** Free plan full: the upgrade screen. */
  | { kind: "upgrade"; href: string }
  /** Something stopped it: said in place, under the button. */
  | { kind: "error"; text: string };

const fail = (code: string, id: string): StartConnect => ({
  kind: "error",
  text:
    // The phone app sells nothing: no prices and no bigger plan there.
    code === "accounts_full" && mobileContext()
      ? `Your plan's connected accounts are all in use, so ${connectionLabel(id)} can't be added.`
      : (connectBanner({ connect_error: code, platform: id })?.text ??
        "Couldn't start connecting. Please try again."),
});

/** CRM: a connect blocked by the plan's accounts (once a day per organization). */
async function queueAccountLimit(db: ReturnType<typeof getServiceClient>, orgId: string) {
  await queueQuietly(() =>
    queueForOwners(db, orgId, {
      event: "account_limit",
      dedupeKey: `account_limit:${orgId}:${new Date().toISOString().slice(0, 10)}`,
    }),
  );
}

/** `back` is the page the button is on (checked against the allowlist). */
export async function startConnect(
  id: string,
  mode: "here" | "tab",
  back?: string,
): Promise<StartConnect> {
  const origin = safeReturnPath(back) ?? DEFAULT_RETURN;
  const inApp = mobileContext() !== null;
  // Before anything is looked up, made or recorded (connect-in-app.ts).
  const refused = inApp ? notInApp(id) : null;
  if (refused) return { kind: "error", text: refused };
  const social = isConnectable(id) || SIGNIN_LATER.includes(id);
  if (!social && !isIntegrationKind(id)) return fail("unavailable", id);
  const tenant = await getTenantFor("accounts.manage");
  if (!tenant) return fail("not_allowed", id);
  const db = getServiceClient();
  if (statusOf(await loadPlatformStatuses(db), id) !== "available") return fail("unavailable", id);
  if (social && !(await roomForAnotherAccount(db, tenant.id))) {
    await queueAccountLimit(db, tenant.organizationId);
    // Free: the upgrade pop-up over this page, never an add-on (19 and 23 Nov).
    // A new organization's free month: "Start Solo now" (board C, 30 Nov).
    const popup = await limitPopupHref(db, tenant, origin, id);
    if (popup) return { kind: "upgrade", href: popup };
    return fail("accounts_full", id);
  }

  // X Ads hangs off the brand's X account (docs.zernio.com/connect/connect-ads).
  let postingAccountId: string | undefined;
  if (id === "xads") {
    const { data } = await db
      .from("social_accounts")
      .select("zernio_account_id")
      .eq("tenant_id", tenant.id)
      .eq("platform", "twitter")
      .eq("status", "active")
      .limit(1)
      .maybeSingle();
    if (!data?.zernio_account_id) return fail("needs_x", id);
    postingAccountId = data.zernio_account_id;
  }

  const appUrl = process.env.APP_URL ?? "";
  // Only social accounts count: the first one lands on setup step 2 (reading the inbox).
  const firstAccount = social && (await isFirstAccount(db, tenant.id));
  const after = firstAccount ? firstConnectHref(id) : null;
  // Facebook comes back to Waggle's own one-Page picker first (approved 8 Dec), which then goes
  // on to the same return address as below. Never in the phone app, which refuses it above.
  const ownPicker = social && usesOwnPicker(id);
  const returnPath = inApp
    ? appReturnHref(id)
    : ownPicker
      ? facebookReturnHref({ via: mode === "tab" ? "tab" : "here", origin, firstAccount })
      : mode === "tab"
        ? withParams("/connect/done", { platform: id, back: after ?? origin })
        : connectReturnHref({ origin, platform: id, firstAccount });
  // Back from Instagram on a phone (approved 14 Dec): Instagram, Facebook and TikTok come back
  // through /connect/back, which works signed out (the platform's app often opens the return in
  // its own browser). It carries a one-time sign-in for "Back to Waggle": 15 minutes, once, this
  // login, only after the account arrived. Never logged; without one the page still offers Safari.
  // Not from the phone app, which is still signed in when it opens again.
  let redirectUrl = `${appUrl}${returnPath}`;
  if (social && usesConnectBack(id) && !inApp) {
    const made = await makeSignInHandoff(db, {
      userId: tenant.userId,
      organizationId: tenant.organizationId,
      platform: id as HandoffPlatform,
      now: new Date(),
      purpose: "connect_back",
      ttlMs: CONNECT_BACK_TTL_MS,
    }).catch((e: unknown) => {
      Sentry.captureException(e, { extra: { step: "connect_back_link", platform: id } });
      return null;
    });
    redirectUrl = `${appUrl}${connectBackHref(returnPath, made?.ok ? made.token : null)}`;
  }
  let authUrl: string;
  try {
    const { profileId } = await ensureZernioProfile({ db, social: getSocialProvider }, tenant.id);
    if (social) {
      ({ authUrl } = await getSocialProvider().getConnectUrl({
        platform: id as PlatformId,
        profileId,
        redirectUrl,
        ...(ownPicker ? { headless: true } : {}),
      }));
    } else {
      const r = await getSocialProvider().getIntegrationConnectUrl({
        kind: id as IntegrationKind,
        profileId,
        postingAccountId,
        redirectUrl,
        signal: AbortSignal.timeout(20_000),
      });
      if ("alreadyConnected" in r) return { kind: "connected" };
      authUrl = r.authUrl;
    }
    // "Before you connect" first (this tab): the sign-in hasn't started yet. Continue asks again
    // (mode "tab"), and that is the try recorded, so the note no longer leaves a try behind that
    // reads as abandoned (8 Dec).
    const noteFirst = mode === "here" && needsConnectNote(id, authUrl, appUrl);
    const startedIn = inApp ? "app" : mode;
    if (!noteFirst) {
      await writeAudit(db, {
        tenantId: tenant.id,
        action: "account_connect_started",
        actor: tenant.userId,
        details: { platform: id, mode: startedIn },
      });
      // Fix 1 (24 Nov): every connect is recorded, so a failed or abandoned one leaves a trace.
      // 8 Dec: with the device, the screen it started from and the try's context.
      const userAgent = (await headers()).get("user-agent");
      await traceQuietly(async () =>
        recordConnectStart(db, {
          tenantId: tenant.id,
          organizationId: tenant.organizationId,
          userId: tenant.userId,
          platform: id,
          mode: startedIn,
          userAgent,
          details: await connectStartDetails({
            userAgent,
            origin: inApp ? null : origin,
            firstAccount: social ? firstAccount : null,
            // Zernio's welcome screen is asked for on every sign-in but Facebook's headless one.
            welcomeScreen: social && !ownPicker,
          }),
        }),
      );
    }
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, platform: id } });
    const planLimit = error instanceof SocialProviderError && error.details.status === 402;
    return fail(planLimit ? "plan_limit" : "unavailable", id);
  }

  if (mode === "tab") return { kind: "open", url: authUrl, after };
  // Remember what this platform's sign-in showed (Staff → Platforms), the mock aside.
  const welcome = opensWelcome(authUrl, appUrl);
  try {
    const host = new URL(authUrl).host;
    const mock = host === (appUrl ? new URL(appUrl).host : "") || host.startsWith("localhost");
    if (!mock) await recordSignin(db, id, welcome ? "welcome" : "platform").catch(() => undefined);
  } catch {
    // not a URL: the client refuses it below
  }
  return needsConnectNote(id, authUrl, appUrl) ? { kind: "note" } : { kind: "go", url: authUrl };
}
