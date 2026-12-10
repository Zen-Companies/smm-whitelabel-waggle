import { writeAudit } from "@/lib/audit";
import type { ServiceClient } from "@/lib/supabase/service";

// Onboarding gate (owner, 7 Dec): until the owner is through onboarding (a first win, or leaving
// through one of setup's own links), an app page sends them back to setup. Settings → Account
// and Staff always open. Pure decision here; the dashboard layout applies it.

export type OnboardingDoneHow = "first_win" | "left" | "setup_done";

/** Setup's own pages: a link from one of these into the app is the owner choosing to leave. */
const SETUP_PAGES = [
  "/setup",
  "/connect",
  "/connect-more",
  "/checkout",
  "/catch-up",
  "/phone",
  "/welcome",
  "/start",
];

const under = (p: string, base: string) => p === base || p.startsWith(`${base}/`);

function pathOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url, "http://waggle.local").pathname.replace(/\/$/, "") || "/";
  } catch {
    return null;
  }
}

export type OnboardingGate = { kind: "open" } | { kind: "leave" } | { kind: "resume"; to: string };

/**
 * What an app page does for an owner mid-onboarding. `done`: through onboarding already.
 * `referer`: the page the request came from (a setup page means one of its links was tapped).
 */
export function onboardingGate(input: {
  enabled: boolean;
  done: boolean;
  path: string;
  referer: string | null;
}): OnboardingGate {
  if (!input.enabled || input.done) return { kind: "open" };
  const p = pathOf(input.path) ?? "/";
  if (under(p, "/settings/account") || under(p, "/admin")) return { kind: "open" };
  const from = pathOf(input.referer);
  if (from && SETUP_PAGES.some((s) => under(from, s))) return { kind: "leave" };
  return { kind: "resume", to: "/setup" };
}

/**
 * Onboarding audit (10 Dec): an owner who left setup for the app (onboarding "left") and then picks
 * where to start on setup's choice (browser Back to it, or a saved tab) is back in onboarding:
 * reopened, so setup's next screens and their Back lead through setup again instead of the app's
 * assistant with "← Today". A first win, setup finished or an older business stays done.
 */
export function reopensOnboarding(how: string | null | undefined): boolean {
  return how === "left";
}

/** Marks the business through onboarding, once (true when this call did it). Audited. */
export async function markOnboardingDone(
  db: ServiceClient,
  input: { tenantId: string; how: OnboardingDoneHow; userId: string | null },
): Promise<boolean> {
  const { data, error } = await db
    .from("tenants")
    .update({ onboarding_done_at: new Date().toISOString(), onboarding_done_how: input.how })
    .eq("id", input.tenantId)
    .is("onboarding_done_at", null)
    .select("id");
  if (error) throw new Error(`marking onboarding done failed: ${error.message}`);
  if (!data?.length) return false;
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "onboarding_done",
    actor: input.userId ?? "system",
    details: { how: input.how },
  });
  return true;
}
