"use client";

import { useId, useState, type ReactNode } from "react";
import { Sheet } from "@/components/app/sheet";
import { ConnectTrouble } from "@/features/accounts/client";
import { helpSections, NEED_HELP } from "./connect-below";
import type { SwitchPlatform } from "./connect-help";
import { SwitchHelp } from "./switch-steps";

/**
 * "Need help connecting?" (Connect screen, tidier: option A, approved 16 Dec): one row under the
 * trust box that opens a sheet (design.md §9.7) with today's two helps as rows opening in place:
 * "How to switch (30 sec)" (the drawn steps, Instagram/Facebook/TikTok tabs) and "Having
 * trouble?" (the tips). Only opened by a tap, never on its own.
 */
export function ConnectHelpSheet({
  platforms,
  initial,
  connect,
}: {
  /** Instagram, Facebook and TikTok while still to connect here (the switch steps' tabs). */
  platforms: SwitchPlatform[];
  /** The tab to open on (the platform last tapped), when known. */
  initial: SwitchPlatform | null;
  /** Each platform's "I switched, connect …" button (a server form). */
  connect: Partial<Record<SwitchPlatform, ReactNode>>;
}) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const sections = helpSections(platforms);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="text-ink hover:text-ink-2 inline-flex min-h-11 cursor-pointer items-center gap-2 self-start text-sm font-semibold"
      >
        <span
          aria-hidden
          className="border-ink-2 text-ink-2 grid size-[18px] place-items-center rounded-full border-[1.5px] text-[11px] font-extrabold"
        >
          ?
        </span>
        {NEED_HELP}
      </button>
      {open && (
        <Sheet labelledBy={titleId} wide onClose={() => setOpen(false)}>
          <h2 id={titleId} className="font-display pr-10 text-[20px] font-semibold">
            {NEED_HELP}
          </h2>
          <div className="divide-line border-line mt-3 flex flex-col divide-y border-t">
            {sections.includes("switch") && (
              <SwitchHelp platforms={platforms} initial={initial} connect={connect} row />
            )}
            <ConnectTrouble row className="pb-1" />
          </div>
        </Sheet>
      )}
    </>
  );
}
