"use client";

import type { Session } from "@supabase/supabase-js";
import { usePathname } from "next/navigation";
import posthog from "posthog-js";
import { Suspense, useEffect } from "react";
import { clientPostHogEnv, posthogEnabled } from "@/lib/posthog-enabled";
import { getBrowserSupabase } from "@/lib/supabase/browser";

/**
 * Puts PostHog on the same person as the login: the Supabase user id only, no email, no name, no
 * person properties. Signed out (or a different login) after being identified: reset, so the next
 * person starts clean. An anonymous visitor is never reset.
 */
function syncIdentity(session: Session | null) {
  if (!posthog.__loaded) return;
  const identified = posthog.get_property("$user_state") === "identified";
  const userId = session?.user?.id;
  if (!userId) {
    if (identified) posthog.reset();
    return;
  }
  if (identified && posthog.get_distinct_id() === userId) return;
  if (identified) posthog.reset();
  posthog.identify(userId);
}

function safeSync(session: Session | null) {
  try {
    syncIdentity(session);
  } catch {
    // Analytics never breaks the page.
  }
}

/** Reads the session from the auth cookie (no network call) and syncs PostHog to it. */
function checkSession() {
  try {
    getBrowserSupabase()
      .auth.getSession()
      .then(({ data }) => safeSync(data.session))
      .catch(() => undefined);
  } catch {
    // Analytics never breaks the page.
  }
}

/**
 * Sign-in, sign-up and sign-out run as server actions that set the auth cookie and redirect in
 * the same tab, which the browser client hears no event for: look at the cookie again after each
 * navigation. usePathname is only safe at the root inside <Suspense> (outside it, prerendering
 * fails), hence its own boundary below.
 */
function OnNavigate() {
  const pathname = usePathname();
  useEffect(() => {
    checkSession();
  }, [pathname]);
  return null;
}

/**
 * Keeps PostHog's identity in step with the Supabase login, from the root layout: the first
 * session on load, onAuthStateChange for sign-in, sign-out and token changes in this tab, and a
 * cookie check after each navigation. Production only (lib/posthog-enabled).
 */
export function PostHogIdentity() {
  const on = posthogEnabled(clientPostHogEnv());

  useEffect(() => {
    if (!on) return;
    try {
      const { data } = getBrowserSupabase().auth.onAuthStateChange((_event, session) =>
        safeSync(session),
      );
      return () => data.subscription.unsubscribe();
    } catch {
      return undefined;
    }
  }, [on]);

  if (!on) return null;
  return (
    <Suspense fallback={null}>
      <OnNavigate />
    </Suspense>
  );
}
