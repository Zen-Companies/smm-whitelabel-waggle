import "server-only";
import * as Sentry from "@sentry/nextjs";
import { requirePhone } from "@/features/account";
import { reconcileOpenConnect } from "@/features/accounts";
import { requireBeta } from "@/features/beta";
import { accessGateFor, orgOnFree } from "@/features/billing";
import { touchActivity } from "@/features/crm";
import { can, listMyOrgs } from "@/features/orgs";
import {
  currentStep,
  freeGate,
  loadMorePlaces,
  loadSetupConnected,
  setupEntry,
  stepsDone,
  type SetupStep,
} from "@/features/setup";
import { hasDayThings } from "@/features/setup/day";
import { isStaffAdmin } from "@/features/staff";
import { getCurrentTenant, openBrandIds } from "@/features/tenants";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { onboardingGate } from "@/lib/setup/onboarding";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { nextSignal } from "./next-signal";
import { toMobileRoute } from "./routes";

// Where should this person be? The website answers in its layouts ((dashboard)/layout.tsx's
// PreCardSwitch and DashboardGate, (setup)/layout.tsx's SetupGate) and on /setup and /connect; the
// phone app has none of those, so it asks here. Same functions, same order: where someone who opens
// /today ends up. A gate changed there must change here too.

/** The organization and business that opened here, null when none did. */
interface Opened {
  orgId: string | null;
  brandId: string | null;
}

export interface CurrentScreen extends Opened {
  route: "phone" | "connect" | "onboarding/setup" | "plan-needed" | "brand-closed" | "tabs/today";
  params: Record<string, string>;
  /** The onboarding step (1 Connect, 2 and 3 setup), null outside onboarding. */
  step: SetupStep | null;
}

const PATH = "/today";

/** Before anything opened, or a closed business: the app keeps what it has. */
const NOTHING: Opened = { orgId: null, brandId: null };

const screen = (
  route: CurrentScreen["route"],
  step: SetupStep | null = null,
  params: Record<string, string> = {},
  opened: Opened = NOTHING,
): CurrentScreen => ({ route, params, step, ...opened });

/** No business yet: setup's first step. */
const FIRST_STEP = currentStep(stepsDone({ connected: false, saved: null, finished: false }));

/**
 * What `work` returns, or the screen it redirects to when there is no open business. Connect
 * carries what did open (an organization with no business yet); a closed business, nothing.
 */
async function openOr<T>(
  work: () => Promise<T>,
  opened: Opened = NOTHING,
): Promise<{ open: T } | { sentTo: CurrentScreen }> {
  try {
    return { open: await work() };
  } catch (error) {
    const signal = nextSignal(error);
    const route = signal && "redirect" in signal ? toMobileRoute(signal.redirect).route : null;
    if (route === "brand-closed") return { sentTo: screen(route) };
    if (route === "connect") return { sentTo: screen(route, FIRST_STEP, {}, opened) };
    throw error;
  }
}

/** Connect, saying when the owner already began "Your day with Waggle" for this business. */
async function connectScreen(
  db: ServiceClient,
  opened: { orgId: string; brandId: string },
  step: SetupStep | null,
) {
  const tenantId = opened.brandId;
  // Only a hint: without it Connect opens all the same.
  const begun = await hasDayThings(db, tenantId).catch((e: unknown) => {
    Sentry.captureException(e, { extra: { tenantId, step: "mobile_day_hint" } });
    return false;
  });
  return screen("connect", step, begun ? { day: "1" } : {}, opened);
}

/**
 * The screen the phone app shows now, with the organization and business it was worked out for:
 * the app keeps those and names them on every later call. `connecting`: the platform whose sign-in
 * just came back, as the website's /setup?connecting=.
 */
export async function currentScreen(input: { connecting?: string }): Promise<CurrentScreen> {
  const db = getServiceClient();
  const user = await getCurrentUser();
  await requireBeta();
  const admin = await isStaffAdmin();
  if (!admin) {
    const phoneFirst = await requirePhone({
      userId: user.id,
      createdAt: user.created_at,
      path: PATH,
    });
    if (phoneFirst) return screen("phone");
  }
  // "Last active", here as in setup's layout: before the plan check, with or without a business
  // (the dashboard's does it in its header, once one is open). Never in the way.
  await touchActivity(db, user.id).catch(() => undefined);

  const ids = await openOr(openBrandIds);
  if ("sentTo" in ids) return ids.sentTo;
  const { orgId } = ids.open;
  const role = (await listMyOrgs()).find((o) => o.id === orgId)?.role;
  const isOwner = !!role && can(role, "billing.view");
  const access =
    admin || !orgId
      ? { kind: "open" as const }
      : await accessGateFor({ orgId, isOwner, path: PATH });
  if (access.kind === "preCard") return screen("plan-needed", null, {}, ids.open);

  const business = await openOr(getCurrentTenant, ids.open);
  // The closed page has no plan check; Connect and the app do.
  if ("sentTo" in business && business.sentTo.route === "brand-closed") return business.sentTo;
  if (access.kind === "locked") return screen("plan-needed", null, {}, ids.open);
  if ("sentTo" in business) return business.sentTo;

  const tenant = business.open;
  const opened = { orgId: tenant.organizationId, brandId: tenant.id };
  if (admin) return screen("tabs/today", null, {}, opened);

  const quiet = quietPathEnabled();
  // Only the owner is held in onboarding.
  if (tenant.role === "owner") {
    const { data: t, error } = await db
      .from("tenants")
      .select("onboarding_done_at, setup_screen, setup_done_at")
      .eq("id", tenant.id)
      .maybeSingle();
    if (error) throw new Error(`onboarding lookup failed: ${error.message}`);
    const done = !t || !!t.onboarding_done_at;
    if (t && onboardingGate({ enabled: quiet, done, path: PATH }).kind === "resume") {
      return onboardingScreen(db, {
        opened,
        saved: t.setup_screen,
        finished: !!t.setup_done_at,
        connecting: input.connecting,
      });
    }
  }
  // Quiet path off: a Free owner's home is What's waiting, which opens Connect while nothing was
  // ever connected. The app has no such screen, so otherwise Today stands in for it.
  if (isOwner && freeGate(PATH, { freeApp: quiet })) {
    const onFree = await orgOnFree(db, tenant.organizationId).catch(() => false);
    if (onFree && !(await loadMorePlaces(db, tenant.id)).connected) {
      return connectScreen(db, opened, null);
    }
  }
  return screen("tabs/today", null, {}, opened);
}

/** Held in onboarding: /setup, which opens Connect until an account is connected or connecting. */
async function onboardingScreen(
  db: ServiceClient,
  input: {
    opened: { orgId: string; brandId: string };
    saved: string | null;
    finished: boolean;
    connecting?: string;
  },
): Promise<CurrentScreen> {
  const { opened, saved, finished, connecting } = input;
  const tenantId = opened.brandId;
  let { connected } = await loadSetupConnected(db, tenantId);
  if (!connected) {
    // As /connect does first: a try still open may have finished in the platform's own app.
    await reconcileOpenConnect(tenantId);
    ({ connected } = await loadSetupConnected(db, tenantId));
  }
  const step = currentStep(stepsDone({ connected, saved, finished }));
  if (setupEntry({ connected, connecting: !!connecting }) === "welcome") {
    return connectScreen(db, opened, step);
  }
  return screen("onboarding/setup", step, connecting && !connected ? { connecting } : {}, opened);
}
