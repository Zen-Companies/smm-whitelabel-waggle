import * as Sentry from "@sentry/nextjs";
import { NextResponse, type NextRequest } from "next/server";
import {
  asksForPage,
  connectErrorHref,
  connectPickedPage,
  FACEBOOK_PICKER_PATH,
  loadPickerPages,
  parseReturnContext,
  parseSelectPageReturn,
  passThroughHref,
  PICK_COOKIE,
  pickCookieOptions,
  pickDecision,
  pickErrorHref,
  pickedHref,
  sealPick,
  traceOf,
  type PickCookie,
} from "@/features/accounts";
import { getTenantFor } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";

// Where Facebook's headless sign-in comes back (board "One Facebook Page per business", approved
// 8 Dec). No Page to pick (a success Zernio finished itself, or an error): on to today's return
// address with Zernio's params unchanged. A Page to pick: the sign-in data goes into an encrypted
// 10-minute cookie and the browser goes to the picker's clean address (no token in it). Only one
// Page, not on another business: it connects here, straight away (decision 1), so the picker page
// itself never connects anything when it's opened.

const go = (request: NextRequest, href: string) =>
  NextResponse.redirect(new URL(href, request.url), 303);

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const ctx = parseReturnContext(params);
  // Zernio's request_id and stage, kept to the final redirect (8 Dec).
  const trace = traceOf(params);
  if (!asksForPage(params)) return go(request, passThroughHref(ctx, params));

  const tenant = await getTenantFor("accounts.manage");
  if (!tenant) return go(request, connectErrorHref(ctx.origin, "not_allowed", "facebook"));
  const ret = parseSelectPageReturn(params);
  if (!ret) return go(request, pickErrorHref(ctx, "invalid_callback", trace));
  // The sign-in is for the business open now (another tab may have switched it).
  if (!tenant.zernioProfileId || tenant.zernioProfileId !== ret.profileId) {
    return go(request, connectErrorHref(ctx.origin, "expired", "facebook"));
  }

  const pick: PickCookie = {
    v: 1,
    tenantId: tenant.id,
    profileId: ret.profileId,
    tempToken: ret.tempToken,
    connectToken: ret.connectToken,
    userProfile: ret.userProfile,
    via: ctx.via,
    origin: ctx.origin,
    firstAccount: ctx.firstAccount,
    createdAt: Date.now(),
    requestId: trace.requestId,
    stage: trace.stage,
  };
  const db = getServiceClient();
  try {
    const { pages } = await loadPickerPages({ db }, tenant, pick);
    const decision = pickDecision(pages);
    // Today's "Facebook didn't share a Page" (setup and Settings say it in place).
    if (decision.kind === "none")
      return go(request, pickErrorHref(ctx, "no_facebook_pages", trace));
    if (decision.kind === "auto") {
      const account = await connectPickedPage(
        { db },
        { tenantId: tenant.id, userId: tenant.userId, pick, pageId: decision.pageId, auto: true },
      );
      return go(
        request,
        pickedHref(
          ctx,
          {
            accountId: account.accountId,
            username: account.username,
            profileId: ret.profileId,
          },
          trace,
        ),
      );
    }
  } catch (error) {
    // The picker lists them again and says what went wrong in place. Ids only (rule 10).
    Sentry.captureException(error, { extra: { tenantId: tenant.id, platform: "facebook" } });
  }

  const response = go(request, FACEBOOK_PICKER_PATH);
  response.cookies.set(PICK_COOKIE, sealPick(pick), pickCookieOptions);
  return response;
}
