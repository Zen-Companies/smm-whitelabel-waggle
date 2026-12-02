"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Asks the server for the page again every few seconds while something is on its way (a platform
 * connecting, its 30 days being read), and when the tab comes back. After `slowAfterMs` it shows
 * `slow` (a way on); it stops after 10 minutes.
 */
export function RefreshEvery({
  ms = 3_000,
  slowAfterMs = 90_000,
  slow = null,
}: {
  ms?: number;
  slowAfterMs?: number;
  slow?: React.ReactNode;
}) {
  const router = useRouter();
  const [isSlow, setSlow] = useState(false);
  useEffect(() => {
    const id = window.setInterval(() => router.refresh(), ms);
    const stop = window.setTimeout(() => window.clearInterval(id), 10 * 60_000);
    const late = window.setTimeout(() => setSlow(true), slowAfterMs);
    const onFocus = () => router.refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(stop);
      window.clearTimeout(late);
      window.removeEventListener("focus", onFocus);
    };
  }, [ms, router, slowAfterMs]);
  return isSlow && slow ? <>{slow}</> : null;
}
