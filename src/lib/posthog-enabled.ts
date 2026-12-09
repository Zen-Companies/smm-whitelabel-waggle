// Whether this deployment may send anything to PostHog. Pure, no I/O: the browser
// (instrumentation-client, identity) and the server (CRM events, request errors) both decide here.
//
// Only production sends (events cost money): staging, previews and local send nothing. The signal
// is the one the app already uses to tell production from staging (signedOutHome in lib/seo):
// Vercel's VERCEL_ENV is "production" only on the app.gowaggle.ai production deployment; staging
// is a Vercel preview deployment of the staging branch, and local has no VERCEL_ENV at all. The
// browser reads the same value as NEXT_PUBLIC_VERCEL_ENV (mapped in next.config.ts).

export interface PostHogEnv {
  /** The PostHog project token (public). Nothing is sent without one. */
  token: string | undefined;
  /** VERCEL_ENV (server) or NEXT_PUBLIC_VERCEL_ENV (browser). */
  vercelEnv: string | undefined;
  /** "1" (or "true") sends from anywhere: a one-off local test. */
  force: string | undefined;
}

export function posthogEnabled(env: PostHogEnv): boolean {
  if (!env.token?.trim()) return false;
  const forced = env.force === "1" || env.force === "true";
  return forced || env.vercelEnv === "production";
}

/** The browser's settings. Each NEXT_PUBLIC_ name is written out so Next inlines it. */
export function clientPostHogEnv(): PostHogEnv & { host: string } {
  return {
    token: process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim(),
    vercelEnv: process.env.NEXT_PUBLIC_VERCEL_ENV,
    force: process.env.NEXT_PUBLIC_POSTHOG_FORCE,
    host: process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim() || "https://us.i.posthog.com",
  };
}

/** The server's settings: the same token and host, the server's own VERCEL_ENV and override. */
export function serverPostHogEnv(): PostHogEnv & { host: string } {
  return {
    token: process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim(),
    vercelEnv: process.env.VERCEL_ENV,
    force: process.env.POSTHOG_FORCE,
    host: process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim() || "https://us.i.posthog.com",
  };
}

/** Pages never recorded in session replay: sign-in, passwords, auth links and card checkout. */
const NO_REPLAY = [
  /^\/login(\/|$)/,
  /^\/signup(\/|$)/,
  /^\/reset(\/|$)/,
  /^\/forgot(\/|$)/,
  /^\/auth(\/|$)/,
];
const NO_REPLAY_PREFIX = ["/checkout", "/plan/checkout"];

export function isNoReplayPath(pathname: string): boolean {
  return (
    NO_REPLAY.some((re) => re.test(pathname)) ||
    NO_REPLAY_PREFIX.some((prefix) => pathname.startsWith(prefix))
  );
}

/**
 * A URL with every query parameter dropped except utm_* (links carry emails, tokens, Stripe
 * session ids and error text: CLAUDE.md rule 10), and without its hash. Anything unparseable
 * becomes "" rather than being sent as is.
 */
export function scrubUrl(raw: string): string {
  try {
    const relative = raw.startsWith("/") && !raw.startsWith("//");
    const url = new URL(raw, "https://x.invalid");
    const kept = new URLSearchParams();
    url.searchParams.forEach((value, key) => {
      if (key.startsWith("utm_")) kept.append(key, value);
    });
    const query = kept.toString();
    const base = relative ? url.pathname : `${url.origin}${url.pathname}`;
    return query ? `${base}?${query}` : base;
  } catch {
    return "";
  }
}
