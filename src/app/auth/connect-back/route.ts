import * as Sentry from "@sentry/nextjs";
import { NextResponse, type NextRequest } from "next/server";
import { HANDOFF_FAILED_PATH } from "@/features/auth";
import { accountArrived, recordReturnVia, safeBackTarget } from "@/features/accounts";
import { peekSignInHandoff, redeemSignInHandoff, signInAsUser } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import { siteUrl } from "../site-url";

// Board "Back from Instagram on a phone" (approved 14 Dec), screen 5: "Back to Waggle" on the
// return page, when the phone didn't switch to Safari or Chrome. The one-time sign-in made at the
// Continue tap (purpose connect_back: 15 minutes, once, that login) signs the owner in here, in
// the app's browser, and goes on to the real return address (decision 1). Only after the account
// arrived for that try (decision 2); Facebook's own Page picker needs the sign-in to finish, so
// Facebook goes on once its sign-in said yes. Anything else: sign-in with "You switched
// browsers." The token is never logged.

/** The account usually arrives (Zernio's webhook) within seconds of the return. */
const WAIT_MS = 8000;
const POLL_MS = 1000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function GET(request: NextRequest) {
  const failed = () => NextResponse.redirect(siteUrl(request, HANDOFF_FAILED_PATH));
  const db = getServiceClient();
  const params = request.nextUrl.searchParams;
  const to = safeBackTarget(params.get("to"));
  const token = params.get("k");
  try {
    if (!to) return failed();
    const link = await peekSignInHandoff(db, token, new Date(), "connect_back");
    if (!link) return failed();
    if (link.platform !== "facebook") {
      let arrived = false;
      for (let waited = 0; waited <= WAIT_MS; waited += POLL_MS) {
        arrived = await accountArrived(db, {
          userId: link.userId,
          platform: link.platform,
          since: link.createdAt,
        });
        if (arrived) break;
        await sleep(POLL_MS);
      }
      if (!arrived) return failed();
    }
    const used = await redeemSignInHandoff(db, token, new Date(), "connect_back");
    if (!used || used.userId !== link.userId) return failed();
    if (!(await signInAsUser(db, used.userId))) return failed();
    await recordReturnVia(db, {
      userId: used.userId,
      platform: used.platform,
      via: "signed_in_here",
    });
    return NextResponse.redirect(siteUrl(request, to));
  } catch (e) {
    Sentry.captureException(e, { extra: { step: "connect_back_signin" } });
    return failed();
  }
}
