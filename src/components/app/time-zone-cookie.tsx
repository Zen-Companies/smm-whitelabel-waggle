"use client";

import type { Session } from "@supabase/supabase-js";
import { usePathname, useRouter } from "next/navigation";
import posthog from "posthog-js";
import { useEffect } from "react";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { TZ_COOKIE } from "@/lib/time/zone";

/**
 * Tells the server the browser's time zone (a cookie), so "today" counts start at the viewer's
 * own midnight. Refreshes once when it first learns or changes the zone.
 */
export function TimeZoneCookie() {
  const router = useRouter();
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone) return;
    const current = document.cookie
      .split("; ")
      .find((c) => c.startsWith(`${TZ_COOKIE}=`))
      ?.slice(TZ_COOKIE.length + 1);
    if (current && decodeURIComponent(current) === zone) return;
    document.cookie = `${TZ_COOKIE}=${encodeURIComponent(zone)}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  }, [router]);
  return null;
}

/**
 * Puts PostHog on the same person as the login. The distinct id is the Supabase user id; the email
 * and name are person properties only. Signed out after being identified: reset, so the next
 * visitor starts clean. An anonymous visitor is never reset.
 */
function syncPostHogIdentity(session: Session | null) {
  if (!posthog.__loaded) return;
  const identified = posthog.get_property("$user_state") === "identified";
  const user = session?.user;
  if (!user?.id) {
    if (identified) posthog.reset();
    return;
  }
  if (identified && posthog.get_distinct_id() === user.id) return;
  // Switching straight from one account to another: start clean first.
  if (identified) posthog.reset();
  const name = user.user_metadata?.full_name;
  posthog.identify(user.id, {
    ...(user.email ? { email: user.email } : {}),
    ...(typeof name === "string" && name ? { name } : {}),
  });
}

/**
 * Keeps PostHog's identity in step with the Supabase login, from the root layout. Sign-in, sign-up
 * and sign-out run as server actions (and Google / email-confirm links), so the browser learns who
 * the user is from the session cookie rather than from a form handler: the Supabase client's
 * events cover same-page changes, and a look at the cookie after each navigation covers the
 * server actions' redirects.
 */
export function PostHogIdentity() {
  const pathname = usePathname();

  useEffect(() => {
    try {
      const { data } = getBrowserSupabase().auth.onAuthStateChange((_event, session) => {
        try {
          syncPostHogIdentity(session);
        } catch {
          // Analytics never breaks the page.
        }
      });
      return () => data.subscription.unsubscribe();
    } catch {
      return undefined;
    }
  }, []);

  useEffect(() => {
    try {
      getBrowserSupabase()
        .auth.getSession()
        .then(({ data }) => syncPostHogIdentity(data.session))
        .catch(() => undefined);
    } catch {
      // Analytics never breaks the page.
    }
  }, [pathname]);

  return null;
}
