// Server-side PostHog (posthog-node): production only (lib/posthog-enabled), never a boot or
// request failure, and never a wait the caller notices. Properties never hold PII or customer
// text (CLAUDE.md rule 10): callers pass ids and short codes only. Server code only (also used
// by instrumentation's onRequestError, which runs outside React's server layer, hence no
// "server-only" import).
import { after } from "next/server";
import { PostHog } from "posthog-node";
import { posthogEnabled, serverPostHogEnv } from "@/lib/posthog-enabled";

let client: PostHog | null | undefined;

export function getPostHogServer(): PostHog | null {
  if (client !== undefined) return client;
  const env = serverPostHogEnv();
  client =
    posthogEnabled(env) && env.token
      ? new PostHog(env.token, {
          host: env.host,
          // Serverless: send each event straight away rather than waiting for a batch or a timer.
          flushAt: 1,
          flushInterval: 0,
          requestTimeout: 2000,
          fetchRetryCount: 0,
        })
      : null;
  return client;
}

/** Waits for queued events, at most `ms`; never rejects. */
export async function flushPostHog(ms = 2500): Promise<void> {
  const posthog = client;
  if (!posthog) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      posthog.flush(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
      }),
    ]);
  } catch {
    // Analytics never fails the caller.
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Captures one event for a signed-in person. `distinctId` is the Supabase user id, the same id
 * the browser identifies with. Inside a request (server action, route handler) the send finishes
 * after the response (`after`), so a webhook never waits on PostHog; elsewhere (scripts) it is
 * awaited, bounded by flushPostHog's timeout.
 */
export async function captureServerEvent(input: {
  distinctId: string;
  event: string;
  properties?: Record<string, string | number | boolean>;
}): Promise<void> {
  try {
    const posthog = getPostHogServer();
    if (!posthog) return;
    posthog.capture({
      distinctId: input.distinctId,
      event: input.event,
      properties: input.properties,
    });
    try {
      after(() => flushPostHog());
    } catch {
      // Outside a request scope: no `after`, so wait here.
      await flushPostHog();
    }
  } catch {
    // Sending analytics must never fail the work that triggered it.
  }
}
