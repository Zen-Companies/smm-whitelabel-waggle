import * as Sentry from "@sentry/nextjs";
import type { Json } from "@/lib/supabase/database.types";
import type { ServiceClient } from "@/lib/supabase/service";

// P0 D2 (launch plan, 1 Dec): each step from sign-up to card, per person, including before a
// business exists (journey_steps). Connect tries are in connect_attempts, not here.

export const JOURNEY_STEPS = [
  "signup_done",
  "screen_viewed",
  "checkout_opened",
  "checkout_cancelled",
  "card_added",
  "trial_canceled",
  "first_reply_approved",
  // The Free flow (board "The whole Free flow", 1 Dec).
  "missed_viewed",
  "answer_started",
  "answer_taught",
  "answers_done",
  "chip_tapped",
  // After the card, the platform they paid for (approved 2 Dec): its own screens.
  "new_platform_viewed",
  // Your day with Waggle (approved 17 Dec), before connecting: ids, kinds and counts only. Things
  // added and days written are also counted against the daily limits (setup/day/actions.ts).
  "day_opened",
  "day_thing_added",
  "day_written",
  "day_shown",
  "day_post_approved",
  "day_taught",
  "day_answered",
  "day_connect_tapped",
  "day_emailed",
  // Many AI calls from one business in a day: one note to staff.
  "try_first_heavy",
] as const;
export type JourneyStep = (typeof JOURNEY_STEPS)[number];

/** The screens whose first view is a step (journey "screen_viewed", details.screen). */
/** checkout and phone (3 Dec): our checkout page and the mobile-number screen after Google. */
export const JOURNEY_SCREENS = [
  "plan_before_card",
  "welcome",
  "setup",
  "plan",
  "today",
  "checkout",
  "phone",
] as const;
export type JourneyScreen = (typeof JOURNEY_SCREENS)[number];

export interface JourneyInput {
  userId: string;
  step: JourneyStep;
  organizationId?: string | null;
  tenantId?: string | null;
  details?: Record<string, string | number | boolean | null>;
  /** Counts once per person: a second write with the same key is ignored. */
  once?: string;
}

/** Pure: the row for one step (keys and text kept short). */
export function journeyRow(input: JourneyInput, now: Date) {
  return {
    user_id: input.userId,
    step: input.step,
    organization_id: input.organizationId ?? null,
    tenant_id: input.tenantId ?? null,
    details: (input.details ?? {}) as Json,
    once_key: input.once ? input.once.slice(0, 120) : null,
    at: now.toISOString(),
  };
}

/**
 * Pure: the screen a page path is, with setup's part (`/setup?screen=connect` → setup, connect),
 * or null for pages that aren't a step.
 */
export function screenOfPath(path: string): { screen: JourneyScreen; part: string | null } | null {
  const url = new URL(path || "/", "http://waggle.local");
  const part = url.searchParams.get("screen");
  switch (url.pathname.replace(/\/$/, "") || "/") {
    case "/connect":
      return { screen: "welcome", part: null };
    case "/setup":
      return { screen: "setup", part: part && /^[a-z_-]{1,30}$/.test(part) ? part : null };
    case "/plan":
      return { screen: "plan", part: null };
    // The plan picker: which wording they saw (approved 2 Dec), each counted once.
    case "/connect-more":
      return {
        screen: "plan",
        part: url.searchParams.get("why") === "ai" ? "worker_bee" : "platforms",
      };
    case "/today":
      return { screen: "today", part: null };
    default:
      return null;
  }
}

/**
 * Records a step. Never throws and never stops what the person did: a failure goes to Sentry
 * with ids only.
 */
export async function recordJourney(
  db: ServiceClient,
  input: JourneyInput,
  now: Date = new Date(),
): Promise<void> {
  try {
    const row = journeyRow(input, now);
    const { error } = input.once
      ? await db
          .from("journey_steps")
          .upsert(row, { onConflict: "user_id,once_key", ignoreDuplicates: true })
      : await db.from("journey_steps").insert(row);
    if (error) throw new Error(error.message);
  } catch (e) {
    Sentry.captureException(e, { extra: { step: input.step, userId: input.userId } });
  }
}

/** A screen's first view by this person (setup counts each of its parts once). */
export function recordScreen(
  db: ServiceClient,
  input: {
    userId: string;
    screen: JourneyScreen;
    part?: string | null;
    organizationId?: string | null;
    tenantId?: string | null;
  },
): Promise<void> {
  const name = input.part ? `${input.screen}:${input.part}` : input.screen;
  return recordJourney(db, {
    userId: input.userId,
    step: "screen_viewed",
    organizationId: input.organizationId,
    tenantId: input.tenantId,
    details: { screen: input.screen, ...(input.part ? { part: input.part } : {}) },
    once: `screen:${name}`,
  });
}
