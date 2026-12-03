"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * The footer while Waggle is still on a message (after Try again, or a message just in): what
 * it's doing, with a spinner, instead of "Answered". Realtime refreshes the page when it moves;
 * a slow poll covers a missed event. Said in place, never a toast (design.md §4).
 */
export function WorkingFooter({ text }: { text: string }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 5_000);
    return () => clearInterval(t);
  }, [router]);
  return (
    <p
      role="status"
      className="bg-subtle text-ink-2 inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm"
    >
      <LoaderCircle className="size-4 motion-safe:animate-spin" strokeWidth={1.75} aria-hidden />
      {text} This takes a few seconds.
    </p>
  );
}
