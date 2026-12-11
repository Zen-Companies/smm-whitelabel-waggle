"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ExitLink } from "./exit-link";

// Setup's way out (Finish later) can be held by a screen while leaving would lose something: the
// batch screen holds it during "Sending… Undo", so the send isn't dropped by a click away.

const WayOutContext = createContext<{ held: boolean; hold: (on: boolean) => void } | null>(null);

export function WayOutProvider({ children }: { children: ReactNode }) {
  const [held, hold] = useState(false);
  return <WayOutContext.Provider value={{ held, hold }}>{children}</WayOutContext.Provider>;
}

/** Hides Finish later while `on` (and gives it back when the screen goes). */
export function useHoldWayOut(on: boolean): void {
  const hold = useContext(WayOutContext)?.hold;
  useEffect(() => {
    if (!hold) return;
    hold(on);
    return () => hold(false);
  }, [hold, on]);
}

export function FinishLater() {
  if (useContext(WayOutContext)?.held) return null;
  return (
    // One of the 3 ways out of onboarding (owner, 10 Dec): marks it done, then Today.
    <ExitLink how="finish_later" to="/today" className="text-ink-3 hover:text-ink text-[12.5px]">
      Finish later
    </ExitLink>
  );
}
