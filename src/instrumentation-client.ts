import * as Sentry from "@sentry/nextjs";
import posthog from "posthog-js";
import { clientPostHogEnv, isNoReplayPath, posthogEnabled, scrubUrl } from "@/lib/posthog-enabled";
import { sentryOptions } from "@/lib/sentry";

// NEXT_PUBLIC_SENTRY_DSN is mapped from SENTRY_DSN in next.config.ts.
Sentry.init({ dsn: process.env.NEXT_PUBLIC_SENTRY_DSN, ...sentryOptions });

// PostHog: production only (lib/posthog-enabled). Customer message text must never reach it
// (CLAUDE.md rule 10): autocapture sends no element text or attributes, replay masks every bit of
// text and every input, URLs lose their query (but utm_*), and network bodies are never recorded.
const posthogEnv = clientPostHogEnv();
const posthogOn = posthogEnabled(posthogEnv);

/** Event properties that hold a URL: scrubbed before anything is sent. */
const URL_PROPERTIES = ["$current_url", "$referrer", "$prev_pageview_url", "$initial_current_url"];

/** Attributes that can carry message text (tooltips, labels, alt text): masked in replay. */
const TEXT_ATTRIBUTES = ["title", "alt", "aria-label", "aria-description", "placeholder", "value"];

if (posthogOn && posthogEnv.token) {
  posthog.init(posthogEnv.token, {
    api_host: posthogEnv.host,
    // PostHog's current defaults, which include pageviews on App Router navigations
    // (capture_pageview: "history_change").
    defaults: "2026-08-30",
    person_profiles: "identified_only",
    capture_exceptions: true,
    autocapture: { capture_copied_text: false, capture_value_css_selector_allowlist: [] },
    mask_all_text: true,
    mask_all_element_attributes: true,
    mask_personal_data_properties: true,
    // Sign-in, password and checkout pages are never recorded (on later navigations too, below).
    disable_session_recording: isNoReplayPath(window.location.pathname),
    session_recording: {
      maskAllInputs: true,
      maskTextSelector: "*",
      maskAttributeFn: (name, value) =>
        TEXT_ATTRIBUTES.includes(name) ? "*".repeat(Math.min(value.length, 12)) : value,
      recordHeaders: false,
      recordBody: false,
      captureJsonLd: false,
      maskCapturedNetworkRequestFn: (request) => ({
        ...request,
        name: scrubUrl(request.name),
        requestHeaders: undefined,
        requestBody: null,
        responseHeaders: undefined,
        responseBody: null,
      }),
    },
    before_send: (event) => {
      if (!event) return null;
      for (const key of URL_PROPERTIES) {
        const value: unknown = event.properties[key];
        if (typeof value === "string") event.properties[key] = scrubUrl(value);
      }
      for (const bag of [event.$set, event.$set_once]) {
        if (!bag) continue;
        for (const key of Object.keys(bag)) {
          const value: unknown = bag[key];
          if (typeof value === "string" && /url|referrer/i.test(key)) bag[key] = scrubUrl(value);
        }
      }
      return event;
    },
  });
}

/** Stops replay before a sign-in or checkout page renders, and starts it again after one. */
function syncReplay(url: string) {
  if (!posthogOn || !posthog.__loaded) return;
  try {
    const pathname = new URL(url, window.location.origin).pathname;
    if (isNoReplayPath(pathname)) posthog.stopSessionRecording();
    else if (posthog.config.disable_session_recording) posthog.startSessionRecording();
  } catch {
    // Analytics never breaks navigation.
  }
}

// Next calls this at the start of every App Router navigation (push, replace, back/forward),
// before the new page renders.
export function onRouterTransitionStart(
  url: string,
  navigationType: "push" | "replace" | "traverse",
) {
  Sentry.captureRouterTransitionStart(url, navigationType);
  syncReplay(url);
}
