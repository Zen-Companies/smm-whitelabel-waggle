import "server-only";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { connectErrorSchema, notInApp, platformIdSchema } from "@/features/accounts";
import { can, type Ability } from "@/features/orgs";
import * as setup from "@/features/setup/app";
import { getCurrentTenant, getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { isPlatformId } from "@/lib/social/platforms";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { action, type MobileAction } from "../action";
import { currentScreen } from "../current";

// What onboarding's screens show, as plain data: the website's own loaders, with its pages' checks.
// No way to pay, price or plan name is in any answer: the app doesn't sell plans.

const nothing = z.object({});
const platform = z.string().refine(isPlatformId);

/** A page that only exists with QUIET_PATH_ENABLED on, as its route has it. */
const quiet =
  <I, O>(load: (input: I) => Promise<O>) =>
  async (input: I): Promise<O> => {
    if (!quietPathEnabled()) notFound();
    return load(input);
  };

const orNotAllowed = <T>(shown: T | null): T | { error: string } => shown ?? { error: NOT_ALLOWED };

/** What a screen asks every few seconds, for the open business. */
async function poll<T>(
  ability: Ability,
  load: (db: ServiceClient, tenantId: string) => Promise<T>,
) {
  const tenant = await getTenantFor(ability);
  return tenant ? load(getServiceClient(), tenant.id) : { error: NOT_ALLOWED };
}

/** `notInApp`: why a platform offered here can't be connected in the app, to say before a tap. */
const offered = <P extends { platform: string }>(places: readonly P[]) =>
  places.map((p) => ({ ...p, notInApp: notInApp(p.platform) }));

async function loadSetupScreen(input: { screen?: string; connecting?: string }) {
  const shown = await setup.loadSetupScreen({
    requested: input.screen ?? null,
    connecting: input.connecting,
  });
  if (shown.kind === "not-allowed") return { error: NOT_ALLOWED };
  if (shown.kind !== "results") return shown;
  return { ...shown, story: { ...shown.story, more: offered(shown.story.more) } };
}

async function loadNextPosts() {
  const tenant = await getTenantFor("posts.write");
  if (!tenant) redirect("/setup");
  const shown = await setup.loadNextPostsScreen(getServiceClient(), tenant);
  const { brandName, noCard, paid, posts, hours, connected, needsMedia, scheduleOn } = shown;
  return {
    brandName,
    noCard,
    paid,
    posts,
    hours,
    connected,
    needsMedia,
    scheduleOn,
    schedule: shown.offer.schedule,
  };
}

async function loadWaitingPosts() {
  const tenant = await getCurrentTenant();
  const home = await setup.loadEngagementHome(getServiceClient(), tenant);
  const { brandName, platformId, platformName, connected, posts } = home;
  return {
    brandName,
    platformId,
    platformName,
    connected,
    posts,
    waiting: can(tenant.role, "replies.approve") ? home.waiting : null,
  };
}

async function loadDmsAnswer({ from }: { from: "dms" | "engagement" }) {
  const shown = await setup.loadDmsAnswer(from);
  return orNotAllowed(shown && { ...shown, others: offered(shown.others) });
}

async function loadNextAccount({ connect }: { connect?: string }) {
  const shown = await setup.loadNextAccount(connect ?? null);
  const { businessName, suggested, places, connected, canConnect, paid, room } = shown;
  return {
    businessName,
    suggested,
    places: offered(places),
    connected,
    canConnect,
    /** How many more accounts the plan takes; null without a plan. */
    room: paid ? Math.max(0, room) : null,
  };
}

async function loadScheduled() {
  const shown = await setup.loadScheduled();
  if (!shown) return { scheduled: null };
  const { failed, posts, scheduledOn, needsMedia, hasInstagram } = shown;
  return { scheduled: { failed, posts, scheduledOn, needsMedia, hasInstagram } };
}

async function loadMissedReturn({ lastVisit }: { lastVisit: number }) {
  const shown = await setup.loadMissedReturn(lastVisit);
  return { ...shown, more: offered(shown.more) };
}

async function loadMissedAnswer(input: { platform?: string }) {
  const shown = await setup.loadMissedAnswer(input.platform ?? null);
  return orNotAllowed(shown && { ...shown, more: offered(shown.more) });
}

/** What each onboarding screen opens with, and what it asks while it waits. */
export const setupScreenEntries = {
  // The screen to open, asked at start, on coming back and after an onboarding action. Any brand,
  // so it can say that the open one was closed.
  "setup.current": action({
    brand: "any",
    input: z.object({
      /** The platform whose sign-in just came back, while its account is on its way. */
      connecting: z.string().max(40).optional(),
    }),
    run: currentScreen,
  }),
  "setup.loadConnectScreen": action({
    /** What the sign-in came back with. */
    input: z.object({
      platform: platformIdSchema.optional(),
      error: connectErrorSchema.optional(),
    }),
    run: setup.loadConnectScreen,
  }),
  "setup.loadSetupScreen": action({
    input: z.object({
      /** A screen asked for; without one, where they left off. */
      screen: z.string().max(40).optional(),
      connecting: z.string().max(40).optional(),
    }),
    run: loadSetupScreen,
  }),
  "setup.loadConnecting": action({
    input: z.object({
      /** After about 20 seconds: also ask whether the account arrived without telling us. */
      reconcile: z.boolean().default(false),
    }),
    run: (input) =>
      poll("accounts.manage", (db, tenantId) => setup.loadConnecting(db, tenantId, input)),
  }),
  "setup.loadReadingProgress": action({
    input: nothing,
    run: () => poll("inbox.read", setup.loadReadingProgress),
  }),
  "setup.loadStrip": action({
    input: nothing,
    run: () => poll("inbox.read", (db, tenantId) => setup.loadSetupStrip(db, tenantId)),
  }),
  "setup.loadDmsAnswer": action({
    input: z.object({ from: z.enum(["dms", "engagement"]).default("dms") }),
    run: quiet(loadDmsAnswer),
  }),
  "setup.loadFirstPost": action({
    input: z.object({
      /** One of the 3 saved posts. */
      savedId: z.uuid().optional(),
      /** Another one after the first. */
      fresh: z.boolean().optional(),
      /** The post approved in Your day with Waggle. */
      day: z.boolean().optional(),
    }),
    run: quiet(setup.loadFirstPost),
  }),
  "setup.loadNextPosts": action({ input: nothing, run: quiet(loadNextPosts) }),
  "setup.loadWaitingPosts": action({ input: nothing, run: quiet(loadWaitingPosts) }),
  // Also schedules the saved posts when the plan is paid, as opening the page does.
  "setup.loadScheduled": action({
    input: nothing,
    run: quiet(loadScheduled),
  }),
  "setup.loadNextAccount": action({
    /** The platform picked before, suggested first. */
    input: z.object({ connect: platform.optional() }),
    run: quiet(loadNextAccount),
  }),
  "setup.loadArrived": action({
    input: z.object({ platform }),
    run: quiet(async (input) => ({ connected: await setup.loadArrived(input.platform) })),
  }),
  "setup.loadMissedReturn": action({
    /** When this phone last showed it (ms). */
    input: z.object({ lastVisit: z.number().int().nonnegative().default(0) }),
    run: loadMissedReturn,
  }),
  "setup.loadMissedAnswer": action({
    input: z.object({ platform: platform.optional() }),
    run: loadMissedAnswer,
  }),
  "setup.loadNewPlatform": action({
    input: z.object({
      platform,
      /** Its sign-in came back with an error. */
      failed: z.boolean().default(false),
    }),
    run: (input) => setup.loadNewPlatform(input.platform, input.failed),
  }),
} satisfies Record<string, MobileAction>;
