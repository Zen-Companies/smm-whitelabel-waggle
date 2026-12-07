"use client";

import { useTransition } from "react";
import { clearStartPathAction } from "./start-path-actions";

/** "← Back" to the choice after the scan (HIG pass, 7 Dec): clears the pick, the page shows it. */
export function BackToChoice({ className }: { className?: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className={className}
      onClick={() =>
        start(async () => {
          await clearStartPathAction().catch(() => ({ ok: false }));
          // A fresh load: the page also remembers the pick on its own until it loads again.
          window.location.reload();
        })
      }
    >
      ← Back
    </button>
  );
}
