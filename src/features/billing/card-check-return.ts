import "server-only";
import { markFreeMonthOnboardingDone } from "@/lib/setup/onboarding";
import { getServiceClient } from "@/lib/supabase/service";
import { auditOrg, loadBilling } from "./billing-store";
import { checkFreeMonthCard } from "./card-check";
import { getStripe } from "./stripe-client";
import { billingFromSubscription } from "./subscription";
import { looksLikeSessionId } from "./trial-conversion";

// The return from the free month's Checkout (Jason, 30 Nov): before the success pop-up, the card
// is checked (card-check.ts). Passed, or Stripe unreachable (the jobs route checks it within
// minutes): on to the page with the success pop-up. Refused: back to the page Checkout was opened
// from, where the locked screen says "This card can't be used for the free month".

/** Pure: a path on this site (never another host), or null. */
export function safeReturnPath(raw: string | null): string | null {
  if (!raw || raw.length > 600) return null;
  if (!/^\/(?![/\\])[^\s]*$/.test(raw)) return null;
  const url = new URL(raw, "http://waggle.local");
  return url.origin === "http://waggle.local" ? `${url.pathname}${url.search}` : null;
}

/** Pure: where the success page goes, with the session id filled in. */
export function okPath(ok: string | null, sessionId: string): string | null {
  const path = safeReturnPath(ok);
  return path ? path.replace("SESSION_ID", encodeURIComponent(sessionId)) : null;
}

export async function cardCheckReturnPath(input: {
  userId: string;
  sessionId: string | null;
  ok: string | null;
  no: string | null;
}): Promise<string> {
  const fallback = "/plan";
  const no = safeReturnPath(input.no) ?? fallback;
  const { sessionId } = input;
  if (!looksLikeSessionId(sessionId)) return no;
  const ok = okPath(input.ok, sessionId) ?? fallback;
  const stripe = getStripe();
  if (!stripe) return ok;
  const db = getServiceClient();
  let session;
  try {
    session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["subscription"] });
  } catch {
    return ok;
  }
  const orgId = session.client_reference_id;
  if (!orgId || session.status !== "complete" || session.metadata?.card_check !== "1") return ok;
  // Only someone in that organization (the Owner who just paid) gets its result.
  const { data: member } = await db
    .from("organization_members")
    .select("role")
    .eq("organization_id", orgId)
    .eq("user_id", input.userId)
    .maybeSingle();
  if (!member) return ok;
  const sub = session.subscription;
  const bill = await loadBilling(db, orgId);
  // Stored now (the webhook may land later), unless this subscription was already refused.
  if (sub && typeof sub !== "string" && !bill?.card_refused_subscriptions?.includes(sub.id)) {
    const row = billingFromSubscription(sub);
    await db
      .from("org_billing")
      .update({ ...row, updated_at: new Date().toISOString() })
      .eq("organization_id", orgId)
      .eq("stripe_customer_id", row.stripe_customer_id);
  }
  const result = await checkFreeMonthCard(db, stripe, orgId, { actor: input.userId }).catch(
    (e: unknown) => {
      console.error("billing: card check on return failed", {
        orgId,
        error: e instanceof Error ? e.message : "unknown",
      });
      return "retry" as const;
    },
  );
  if (result === "refused") {
    await auditOrg(db, orgId, "billing.card_refused_shown", input.userId, { session: sessionId });
    return no;
  }
  // Onboarding P6 (owner, 11 Dec): the free month started, so onboarding is finished (the webhook
  // does it too, whichever lands first). Never in the way of the page.
  await markFreeMonthOnboardingDone(db, { organizationId: orgId, userId: input.userId }).catch(
    (e: unknown) =>
      console.error("billing: ending onboarding on the free month failed", {
        orgId,
        error: e instanceof Error ? e.message : "unknown",
      }),
  );
  return ok;
}
