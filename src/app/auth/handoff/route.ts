import * as Sentry from "@sentry/nextjs";
import { NextResponse, type NextRequest } from "next/server";
import { HANDOFF_FAILED_PATH, handoffLanding } from "@/features/auth";
import { redeemSignInHandoff, signInAsUser } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import { siteUrl } from "../site-url";

// Onboarding Fix 8 (approved 4 Dec): the one-time sign-in link the in-app card copies at Connect,
// opened in Safari or Chrome. A valid link is used up first (once, 10 minutes, the login that made
// it), then that login is signed in here: a magic-link token made on the server for its email and
// verified at once, so Supabase sets the session cookies and its token never leaves the server.
// Then Connect, with "You're in Safari now. Connect Instagram." Anything else: sign-in with "You
// switched browsers. Sign in to carry on." The token is never logged.
export async function GET(request: NextRequest) {
  const failed = () => NextResponse.redirect(siteUrl(request, HANDOFF_FAILED_PATH));
  const db = getServiceClient();
  try {
    const handoff = await redeemSignInHandoff(
      db,
      request.nextUrl.searchParams.get("token"),
      new Date(),
    );
    if (!handoff) return failed();
    if (!(await signInAsUser(db, handoff.userId))) return failed();
    return NextResponse.redirect(siteUrl(request, handoffLanding(handoff.platform)));
  } catch (e) {
    Sentry.captureException(e, { extra: { step: "signin_handoff" } });
    return failed();
  }
}
