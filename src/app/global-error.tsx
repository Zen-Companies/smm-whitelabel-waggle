"use client";

import * as Sentry from "@sentry/nextjs";
import posthog from "posthog-js";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import "./globals.css";

/**
 * The root boundary: catches errors thrown in the root layout, where no other boundary reaches. It
 * replaces the root layout, so it renders its own <html> and <body>. Sentry first, then PostHog
 * (a no-op when PostHog isn't initialized: not production).
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
    if (posthog.__loaded) posthog.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="flex min-h-full flex-col">
        <main className="mx-auto flex w-full max-w-[1240px] flex-col items-center gap-4 px-4 py-16 text-center md:px-8">
          <h1 className="page-title">Something went wrong.</h1>
          <p className="text-ink-2 max-w-sm">Your messages are safe. Try again in a moment.</p>
          <Button variant="primary" onClick={reset}>
            Try again
          </Button>
        </main>
      </body>
    </html>
  );
}
