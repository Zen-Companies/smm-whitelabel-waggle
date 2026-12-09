"use client";

import { useEffect, useRef } from "react";
import { finishFreeSetup } from "./actions";
import { recordAnswerStep } from "./answer-actions";
import { LAST_VISIT_COOKIE, MISSED_SESSION_COOKIE } from "./missed-visit";

/** Marks "What's waiting" as seen for this browser session, and when (for the next visit). */
export function MarkMissedSeen({ waiting, visit }: { waiting: number; visit: "first" | "return" }) {
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    try {
      document.cookie = `${MISSED_SESSION_COOKIE}=1; path=/; samesite=lax`;
      document.cookie = `${LAST_VISIT_COOKIE}=${Date.now()}; path=/; max-age=31536000; samesite=lax`;
    } catch {
      // Cookies blocked: the screen just shows again next time.
    }
    void recordAnswerStep("missed_viewed", { visit, waiting });
    // No dashboard for Free (approved 2 Dec): seeing the first results finishes setup.
    if (visit === "first") void finishFreeSetup().catch(() => undefined);
  }, [visit, waiting]);
  return null;
}
