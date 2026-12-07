import * as Sentry from "@sentry/nextjs";
import { NextResponse, type NextRequest } from "next/server";
import { confirmEmailToken } from "@/features/tenants";
import { safeConfirmNext } from "@/lib/email/confirm-next";
import { getServiceClient } from "@/lib/supabase/service";
import { siteUrl } from "../../site-url";

// Onboarding fix 1 (4 Dec, "the email confirms itself"): the button in the results email and the
// first alert for someone who hasn't confirmed. Opening it confirms the address, then opens the
// page through sign-in (/login sends someone already signed in straight on). Only Waggle's own
// pages (safeConfirmNext); a link that expired or was for an old address shows the confirm page's
// "doesn't work anymore" instead.
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const next = safeConfirmNext(request.nextUrl.searchParams.get("next")) ?? "/today";
  let result: "confirmed" | "already" | "invalid" = "invalid";
  try {
    result = await confirmEmailToken(getServiceClient(), token);
  } catch (e) {
    Sentry.captureException(e, { extra: { step: "confirm_open" } });
  }
  if (result === "invalid") return NextResponse.redirect(siteUrl(request, "/auth/email-confirmed"));
  return NextResponse.redirect(siteUrl(request, `/login?next=${encodeURIComponent(next)}`));
}
