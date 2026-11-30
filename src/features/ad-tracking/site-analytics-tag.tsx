"use client";

import { useEffect } from "react";
import { alreadySent, tagsEnabledHere } from "./conversion-tag";
import {
  analyticsPageUrl,
  GA_MEASUREMENT_ID,
  type SiteEvent,
  type SiteEventParams,
} from "./site-analytics";

type GtagWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
};

/** One event to Analytics. Does nothing unless SiteAnalytics loaded the tag on this page. */
export function trackSiteEvent(event: SiteEvent, params: SiteEventParams = {}) {
  try {
    (window as GtagWindow).gtag?.("event", event, params);
  } catch {
    // A blocked tag never breaks the page.
  }
}

/**
 * Loads Google Analytics once per page load (site-analytics.ts says where and when) and sends
 * the page view with a cleaned address. With `signUp`, also sends `sign_up` once per login.
 */
export function SiteAnalytics({ signUp }: { signUp?: { userId: string; method: string } }) {
  const userId = signUp?.userId;
  const method = signUp?.method;
  useEffect(() => {
    if (!tagsEnabledHere()) return;
    const w = window as GtagWindow;
    if (!w.gtag) {
      try {
        w.dataLayer = w.dataLayer ?? [];
        // gtag's own shape: it queues the `arguments` object until the script arrives.
        w.gtag = function gtag() {
          // eslint-disable-next-line prefer-rest-params
          w.dataLayer?.push(arguments);
        };
        w.gtag("js", new Date());
        w.gtag("config", GA_MEASUREMENT_ID, {
          page_location: analyticsPageUrl(window.location.href) ?? undefined,
        });
        const s = document.createElement("script");
        s.id = "waggle-ga-tag";
        s.async = true;
        s.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
        document.head.appendChild(s);
      } catch {
        return;
      }
    }
    if (userId && method && !alreadySent(`ga-signup-${userId}`)) {
      trackSiteEvent("sign_up", { method });
    }
  }, [userId, method]);
  return null;
}
