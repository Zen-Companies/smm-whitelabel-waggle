"use client";

import { useState } from "react";
import { BeeBody } from "@/components/app/bee";
import { OPEN_FEEDBACK_EVENT } from "./widget";

/**
 * Option B (owner, 8 Dec): the desktop sidebar's "Send feedback", in the floating button's look
 * (ink pill) with its bee, which flies its loop on load and again on hover (none with reduced
 * motion). Opens the same Help & feedback panel.
 */
export function SidebarFeedback() {
  const [flyKey, setFlyKey] = useState(0);
  return (
    <div className="relative" onMouseEnter={() => setFlyKey((k) => k + 1)}>
      <span key={flyKey} aria-hidden className="feedback-bee">
        <svg width="24" height="16" viewBox="0 0 24 16">
          <BeeBody />
        </svg>
      </span>
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event(OPEN_FEEDBACK_EVENT))}
        className="bg-ink text-surface relative min-h-11 w-full cursor-pointer rounded-full px-5 text-sm font-semibold"
      >
        Send feedback
      </button>
    </div>
  );
}
