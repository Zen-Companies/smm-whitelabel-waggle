"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { cn } from "cn";
import { Sheet } from "@/components/app/sheet";
import { PlatformMark } from "@/components/app/platform-mark";
import { PRIMARY, QUIET } from "./setup-frame";

// "+ Add <platform>" mid-onboarding (owner, 7 Dec; HIG: don't pull someone out of a task): a
// pop-up over the screen (bottom sheet on a phone, centred box on a computer) instead of the plan
// page. Start my free month goes to checkout; Not now closes it, nothing lost.

export function AddPlatformSheet({
  platform,
  label,
  mode,
  startHref,
  onClose,
}: {
  platform: string;
  label: string;
  /** post: the first post's "Where it goes". dms: "Waggle only checked …" on What you missed. */
  mode: "post" | "dms";
  startHref: string;
  onClose: () => void;
}) {
  return createPortal(
    <Sheet labelledBy="add-platform-title" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <PlatformMark platform={platform} size={40} />
        <h2
          id="add-platform-title"
          className="font-display text-[22px] leading-tight font-semibold"
        >
          {mode === "post" ? `Post to ${label} too` : `Answer ${label} here too`}
        </h2>
        <p className="text-ink-2 text-[15px]">
          {mode === "post"
            ? "One post goes to every account you add, on the day you pick."
            : "Every message and comment in one inbox"}
        </p>
        <Link href={startHref} className={cn(PRIMARY, "min-h-12 w-full no-underline")}>
          Start my free month
        </Link>
        <p className="text-ink-3 text-center text-[12.5px]">Your card isn&apos;t charged today.</p>
        <button type="button" onClick={onClose} className={cn(QUIET, "justify-center self-center")}>
          Not now
        </button>
      </div>
    </Sheet>,
    document.body,
  );
}
