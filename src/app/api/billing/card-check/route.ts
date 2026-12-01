import { NextResponse } from "next/server";
import { cardCheckReturnPath } from "@/features/billing";
import { getCurrentUser } from "@/lib/supabase/server";

/**
 * Stripe's return from the free month's Checkout (Jason, 30 Nov): checks the card (no prepaid,
 * a $1 hold released), then sends the browser on to the success pop-up, or back to the locked
 * screen when the card is refused. The logic is in the billing feature.
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  const q = new URL(request.url).searchParams;
  const path = await cardCheckReturnPath({
    userId: user.id,
    sessionId: q.get("session_id"),
    ok: q.get("ok"),
    no: q.get("no"),
  });
  return NextResponse.redirect(new URL(path, request.url), 303);
}
