import { writeAudit } from "@/lib/audit";
import type { ServiceClient } from "@/lib/supabase/service";

// Onboarding gate (owner, 7 Dec): until the owner is through onboarding, an app page sends them
// back to setup. Settings → Account and Staff always open. Pure decision here; the dashboard
// layout applies it.
//
// Only 3 things end onboarding (owner, 10 Dec): Finish later, Go to my home, and the first win.
// Nothing else does: a path button, a link into the app or an app page opened by accident brings
// the owner back into setup. (Before 10 Dec a visit from a setup page's link counted as leaving,
// "left".)

export type OnboardingDoneHow =
  | "first_win"
  | "finish_later"
  | "go_home"
  | "setup_done"
  // Onboarding P6 (owner, 11 Dec): starting the free month ends it too, like the first win.
  | "free_month";

/** The owner's own ways out of onboarding (the first win is reached, not chosen). */
export const ONBOARDING_EXITS = ["finish_later", "go_home"] as const;
export type OnboardingExit = (typeof ONBOARDING_EXITS)[number];
export const isOnboardingExit = (v: unknown): v is OnboardingExit =>
  typeof v === "string" && (ONBOARDING_EXITS as readonly string[]).includes(v);

/**
 * Where a way out lands: the owner's home (Today; Free's home redirects there too), or the Inbox
 * with its welcome pop-up (setup's end card in Free mode, "Go to my inbox").
 */
const EXIT_HOMES = ["/today", "/catch-up", "/inbox?welcome=1"];

/** Pure: the page a way out opens: one of the homes, else Today. */
export function exitHome(to: unknown): string {
  return typeof to === "string" && EXIT_HOMES.includes(to) ? to : "/today";
}

/**
 * Onboarding P5 (owner, 11 Dec): where every way out of onboarding lands first for a business
 * without a card: onboarding's own plan screen (one focused offer, Start my free month, and Not
 * now to Today), never the app's /plan page.
 */
export const EXIT_PLAN_FROM = "exit";
export const EXIT_PLAN_PATH = `/connect-more?from=${EXIT_PLAN_FROM}`;

/**
 * Pure: where a way out lands. Without a card, the exit plan screen first (unless the way out is
 * on a plan screen already: `offer` false); with a card, straight to the home it names.
 */
export function exitLanding(input: { noCard: boolean; offer: boolean; to: unknown }): string {
  return input.noCard && input.offer ? EXIT_PLAN_PATH : exitHome(input.to);
}

const under = (p: string, base: string) => p === base || p.startsWith(`${base}/`);

function pathOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url, "http://waggle.local").pathname.replace(/\/$/, "") || "/";
  } catch {
    return null;
  }
}

/**
 * App pages setup itself sends the owner to mid-onboarding, so they open: Settings → Account and
 * Settings → Accounts (setup's "manage your accounts" links), Your plan (the plan step), and Staff.
 */
const OPEN_MID_ONBOARDING = ["/settings/account", "/settings/accounts", "/plan", "/admin"];

export type OnboardingGate = { kind: "open" } | { kind: "resume"; to: string };

/**
 * What an app page does for an owner mid-onboarding. `done`: through onboarding already.
 * Everyone else (not done) is sent back to setup, whatever page they came from.
 */
export function onboardingGate(input: {
  enabled: boolean;
  done: boolean;
  path: string;
}): OnboardingGate {
  if (!input.enabled || input.done) return { kind: "open" };
  const p = pathOf(input.path) ?? "/";
  if (OPEN_MID_ONBOARDING.some((base) => under(p, base))) return { kind: "open" };
  return { kind: "resume", to: "/setup" };
}

/**
 * Back in onboarding (onboarding audit, 10 Dec): an owner who took a way out (Finish later, Go to
 * my home, or "left" before 10 Dec) and then picks where to start on setup's choice (browser Back
 * to it, or a saved tab) is onboarding again: reopened, so setup's next screens and their Back
 * lead through setup instead of the app's assistant with "← Today". A first win, setup finished
 * or an older business stays done. So does one whose setup is finished, however it left
 * (staging QA, 10 Dec): setup has nothing left to lead them through, and reopening it locked
 * them in (after Skip for now, setup sends them to the Inbox, which the gate sent back).
 */
export function reopensOnboarding(how: string | null | undefined, setupDone = false): boolean {
  return !setupDone && (how === "left" || isOnboardingExit(how));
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

/**
 * Onboarding P6 (owner, 11 Dec): the free month started, so every business of the organization
 * still in onboarding is through it ("free_month"), each audited once. Returns how many it marked.
 */
export async function markFreeMonthOnboardingDone(
  db: ServiceClient,
  input: { organizationId: string; userId: string | null },
): Promise<number> {
  const { data, error } = await db
    .from("tenants")
    .select("id")
    .eq("organization_id", input.organizationId)
    .is("onboarding_done_at", null);
  if (error) throw new Error(`onboarding lookup failed: ${error.message}`);
  let marked = 0;
  for (const t of data ?? []) {
    if (await markOnboardingDone(db, { tenantId: t.id, how: "free_month", userId: input.userId })) {
      marked += 1;
    }
  }
  return marked;
}
