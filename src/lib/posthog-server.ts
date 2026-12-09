// Server-side PostHog capture (posthog-node). Missing PostHog config is a no-op (warned outside
// production), never a boot or request failure. Analytics never fails or stalls the caller's own work.
import { PostHog } from "posthog-node";

let client: PostHog | null | undefined;

function getClient(): PostHog | null {
  if (client !== undefined) return client;
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
  if (!token) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured",
      );
    }
    client = null;
    return client;
  }
  client = new PostHog(token, {
    host: process.env.NEXT_PUBLIC_POSTHOG_HOST || undefined,
    flushAt: 1,
    flushInterval: 0,
    requestTimeout: 2000,
    fetchRetryCount: 0,
    enableExceptionAutocapture: true,
  });
  return client;
}

/**
 * Captures one event for a logged-in person. `distinctId` is the Supabase user id, the same id the
 * browser identifies with. Properties must never hold PII (emails, names, phone numbers).
 */
export async function captureServerEvent(input: {
  distinctId: string;
  event: string;
  properties?: Record<string, string | number | boolean>;
}): Promise<void> {
  try {
    const posthog = getClient();
    if (!posthog) return;
    posthog.capture({
      distinctId: input.distinctId,
      event: input.event,
      properties: input.properties,
    });
    await posthog.flush().catch(() => {});
  } catch {
    // Sending analytics must never fail the work that triggered it.
  }
}
