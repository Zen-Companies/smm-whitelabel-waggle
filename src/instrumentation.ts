import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/sentry";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge") {
    Sentry.init({ dsn: process.env.SENTRY_DSN, ...sentryOptions });
  }
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // PostHog AI Observability for the Vercel AI SDK calls. Never fails boot.
    try {
      const { startLlmTelemetry } = await import("@/lib/llm/telemetry");
      await startLlmTelemetry();
    } catch (err) {
      console.warn("PostHog AI Observability could not start", err);
    }
    // PostHog Logs: one start-up line from the dedicated logger. Emitted and left to the batch
    // timer; boot never waits on delivery and never fails on it.
    try {
      const { postHogLog } = await import("@/lib/posthog-logs");
      postHogLog("info", "waggle server started", { runtime: "nodejs" });
    } catch {
      // Logging must never fail boot.
    }
  }
}

// Server-side errors from server components, route handlers and server actions reach PostHog
// here, beside Sentry. Missing PostHog config is a no-op (warned outside production).
const posthogToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();

if (!posthogToken && process.env.NODE_ENV !== "production") {
  console.warn(
    "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured",
  );
}

// Links the error to the browser's PostHog person when its cookie is on the request.
function distinctIdFromCookie(cookieHeader: string | string[] | undefined, token: string) {
  try {
    const header = Array.isArray(cookieHeader) ? cookieHeader.join(";") : cookieHeader;
    const raw = header
      ?.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`ph_${token}_posthog=`))
      ?.slice(`ph_${token}_posthog=`.length);
    if (!raw) return undefined;
    const parsed = JSON.parse(decodeURIComponent(raw)) as { distinct_id?: unknown };
    return typeof parsed.distinct_id === "string" ? parsed.distinct_id : undefined;
  } catch {
    return undefined;
  }
}

export const onRequestError = async (
  ...args: Parameters<typeof Sentry.captureRequestError>
): Promise<void> => {
  Sentry.captureRequestError(...args);

  if (!posthogToken || process.env.NEXT_RUNTIME !== "nodejs") return;
  const [err, request] = args;
  try {
    const { PostHog } = await import("posthog-node");
    const client = new PostHog(posthogToken, {
      host: process.env.NEXT_PUBLIC_POSTHOG_HOST || undefined,
      flushAt: 1,
      flushInterval: 0,
      requestTimeout: 2000,
      fetchRetryCount: 0,
    });
    client.captureException(err, {
      distinctId: distinctIdFromCookie(request.headers.cookie, posthogToken),
      properties: { $current_url: request.path, request_method: request.method },
    });
    await client.shutdown(3000);
  } catch {
    // Sending analytics must never fail the request's own error handling.
  }
};
