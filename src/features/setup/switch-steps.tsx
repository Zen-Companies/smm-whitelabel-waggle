"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
import { isSwitchPlatform, type SwitchPlatform } from "./connect-help";
import { SwitchStepsBody } from "@/features/auth";

// Connect fix 2 (board approved 24 Nov): "How to switch (30 sec)" opening the drawn steps in place,
// one platform at a time. HIG pass (7 Dec): the rule box that listed what each platform needs is
// gone (each tile says it, from connect-hints); the link sits under the platform list.

const LABEL: Record<SwitchPlatform, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
};
const TAB_KEY = "waggle.switch-tab";

function readTab(): SwitchPlatform | null {
  try {
    const v = window.localStorage.getItem(TAB_KEY);
    return isSwitchPlatform(v) ? v : null;
  } catch {
    return null;
  }
}

function saveTab(tab: SwitchPlatform) {
  try {
    window.localStorage.setItem(TAB_KEY, tab);
  } catch {
    // A private window: it opens on the default next time.
  }
}

const TOGGLE =
  "text-ink inline-flex min-h-11 shrink-0 cursor-pointer items-center px-1 text-[13.5px] font-semibold underline underline-offset-4 hover:text-ink-2";

/** The sheet's rows (option A): full width, 44px, the title on the left and a chevron right. */
export const ROW =
  "text-ink flex min-h-11 w-full cursor-pointer items-center gap-2 text-left text-[15px] font-semibold";

/**
 * "How to switch (30 sec)", and the steps it opens. `connect` holds each platform's "I switched, connect …"
 * button (a form made on the server).
 */
export function SwitchHelp({
  platforms,
  initial,
  connect,
  row = false,
}: {
  platforms: SwitchPlatform[];
  /** A row in the "Need help connecting?" sheet (option A, 16 Dec): the title stays, a chevron turns. */
  row?: boolean;
  /** The tab to open on (the platform last tapped), when known. */
  initial: SwitchPlatform | null;
  connect: Partial<Record<SwitchPlatform, ReactNode>>;
}) {
  const [open, setOpen] = useState(false);
  const start = initial && platforms.includes(initial) ? initial : null;
  const [tab, setTab] = useState<SwitchPlatform>(start ?? platforms[0] ?? "instagram");
  const panelId = useId();
  if (platforms.length === 0) return null;
  const pick = (p: SwitchPlatform) => {
    setTab(p);
    saveTab(p);
  };
  const toggle = (
    <button
      type="button"
      className={row ? ROW : TOGGLE}
      aria-expanded={open}
      aria-controls={panelId}
      onClick={() => {
        // Opens on the platform tapped last (remembered on this device).
        if (!open && !start) {
          const last = readTab();
          if (last && platforms.includes(last)) setTab(last);
        }
        setOpen(!open);
      }}
    >
      {row ? (
        <>
          How to switch (30 sec)
          <ChevronDown
            aria-hidden
            className={cn("text-ink-2 ml-auto size-4 transition-transform", open && "rotate-180")}
          />
        </>
      ) : open ? (
        "Hide steps"
      ) : (
        "How to switch (30 sec)"
      )}
    </button>
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex">{toggle}</div>
      {open && (
        <section
          id={panelId}
          aria-label="How to switch"
          className={cn("flex flex-col gap-3", row ? "pb-3" : "card p-3 sm:p-4")}
        >
          {platforms.length > 1 && (
            <div
              role="tablist"
              aria-label="Platform"
              className="bg-line flex gap-1 rounded-[11px] p-[3px]"
            >
              {platforms.map((p) => (
                <button
                  key={p}
                  type="button"
                  role="tab"
                  aria-selected={tab === p}
                  onClick={() => pick(p)}
                  className={cn(
                    "inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[9px] text-[13.5px]",
                    tab === p
                      ? "bg-surface font-bold shadow-[0_1px_2px_rgba(23,20,15,.12)]"
                      : "text-ink-2 font-medium",
                  )}
                >
                  <PlatformMark platform={p} size={16} />
                  {LABEL[p]}
                </button>
              ))}
            </div>
          )}
          <SwitchStepsBody platform={tab} />
          <div className="flex flex-wrap items-center justify-end gap-3">
            <button type="button" className={TOGGLE} onClick={() => setOpen(false)}>
              Hide steps
            </button>
            {connect[tab]}
          </div>
        </section>
      )}
    </div>
  );
}
