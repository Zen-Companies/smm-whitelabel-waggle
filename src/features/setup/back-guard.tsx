"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * The Back rule's exceptions (onboarding P9, owner, 11 Dec): after connecting an account the
 * browser's Back never reopens the platform's sign-in (the pages before this one in the tab's
 * history are the platform's and Zernio's). This page adds one copy of itself to the history, so
 * the first Back stays on it, and then opens `to` (Connect) instead.
 */
export function BackGuard({ to }: { to: string }) {
  const router = useRouter();
  useEffect(() => {
    const here = window.location.href;
    window.history.pushState(window.history.state, "", here);
    const onBack = () => {
      if (window.location.href === here) router.replace(to);
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [to, router]);
  return null;
}
