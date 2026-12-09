import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/sentry";

export function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge") {
    Sentry.init({ dsn: process.env.SENTRY_DSN, ...sentryOptions });
  }
}

/** The browser's PostHog person (the Supabase user id once signed in), from its cookie. */
function distinctIdFromCookie(cookieHeader: string | string[] | undefined, token: string) {
  try {
    const header = Array.isArray(cookieHeader) ? cookieHeader.join(";") : cookieHeader;
    const prefix = `ph_${token}_posthog=`;
    const raw = header
      ?.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(prefix))
      ?.slice(prefix.length);
    if (!raw) return undefined;
    const parsed = JSON.parse(decodeURIComponent(raw)) as { distinct_id?: unknown };
    return typeof parsed.distinct_id === "string" ? parsed.distinct_id : undefined;
  } catch {
    return undefined;
  }
}

// Server errors (server components, route handlers, server actions): Sentry first, exactly as
// before; then PostHog, production and Node only, never failing the error handling itself. The
// URL goes without its query (rule 10).
export async function onRequestError(
  ...args: Parameters<typeof Sentry.captureRequestError>
): Promise<void> {
  Sentry.captureRequestError(...args);

  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { getPostHogServer, flushPostHog } = await import("@/lib/posthog-server");
    const { serverPostHogEnv, scrubUrl } = await import("@/lib/posthog-enabled");
    const posthog = getPostHogServer();
    const token = serverPostHogEnv().token;
    if (!posthog || !token) return;
    const [err, request, context] = args;
    posthog.captureException(err, {
      distinctId: distinctIdFromCookie(request.headers.cookie, token),
      properties: {
        $current_url: scrubUrl(request.path),
        request_method: request.method,
        router_kind: context.routerKind,
        route_path: context.routePath,
        route_type: context.routeType,
      },
    });
    await flushPostHog();
  } catch {
    // Sending analytics must never fail the request's own error handling.
  }
}
