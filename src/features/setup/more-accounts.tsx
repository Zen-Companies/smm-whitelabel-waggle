"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { PlatformMark } from "@/components/app/platform-mark";
import { recordAnswerStep } from "./answer-actions";

// The pitch on every Free screen (board "The whole Free flow", approved 1 Dec): "Waggle only
// checked Instagram. Customers may be waiting here too:" with a + chip per place. Every chip opens
// /plan; the platform rides along so its connect opens right after paying.

export interface MoreChip {
  platform: string;
  label: string;
}

const SHOWN = 3;
const CHIP =
  "border-honey bg-honey-tint text-ink hover:bg-honey/30 inline-flex min-h-10 items-center gap-2 rounded-full border-[1.5px] py-1.5 pr-3 pl-1.5 text-sm font-semibold no-underline";

/** Pure: the plans page for a chip (connect=tiktok), or plain for "+N more" (2 Dec: /add-accounts). */
export function planHrefFor(platform: string | null): string {
  return platform ? `/connect-more?connect=${encodeURIComponent(platform)}` : "/connect-more";
}

const ADD_BUTTON =
  "border-line bg-surface hover:border-honey inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold no-underline";
const ADD_PRIMARY =
  "bg-honey hover:bg-honey-hover inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-[#17140F] no-underline";

/**
 * "Skip, add another platform" / "Add another platform" with the first 2 platforms they could add
 * as logos, then +N (board "The Free flow, screen by screen", approved 2 Dec). Opens the plans.
 */
export function AddPlatformButton({
  more,
  skip = false,
  primary = false,
  label,
  href = "/connect-more",
}: {
  more: MoreChip[];
  skip?: boolean;
  primary?: boolean;
  /** Instead of "(Skip,) add another platform", e.g. "Add TikTok next". */
  label?: string;
  href?: string;
}) {
  const marks = label ? [] : more.slice(0, 2);
  const rest = more.length - marks.length;
  return (
    <Link href={href} className={primary ? ADD_PRIMARY : ADD_BUTTON}>
      {label ?? (skip ? "Skip, add another platform" : "Add another platform")}
      {marks.length > 0 && (
        <span className="flex items-center gap-1" aria-hidden>
          {marks.map((m) => (
            <PlatformMark key={m.platform} platform={m.platform} size={20} />
          ))}
          {rest > 0 && <span className="text-ink-3 text-xs font-semibold">+{rest}</span>}
        </span>
      )}
    </Link>
  );
}

export function MoreAccounts({
  platform,
  more,
  className,
}: {
  /** The connected one's name ("Instagram"). */
  platform: string;
  more: MoreChip[];
  className?: string;
}) {
  if (more.length === 0) return null;
  const shown = more.slice(0, SHOWN);
  const rest = more.length - shown.length;
  return (
    <div
      className={
        className ??
        "border-honey-border bg-honey-tint/50 flex flex-col gap-2.5 rounded-2xl border px-4 py-3"
      }
    >
      <p className="text-ink-2 text-sm">
        <b className="text-ink font-semibold">Waggle only checked {platform}.</b> Customers may be
        waiting here too:
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {shown.map((m) => (
          <Link
            key={m.platform}
            href={planHrefFor(m.platform)}
            className={CHIP}
            aria-label={`Add ${m.label}`}
            onClick={() => void recordAnswerStep("chip_tapped", { platform: m.platform })}
          >
            <PlatformMark platform={m.platform} size={26} />
            {m.label}
            <Plus className="size-4" aria-hidden />
          </Link>
        ))}
        {rest > 0 && (
          <Link
            href={planHrefFor(null)}
            className={CHIP}
            onClick={() => void recordAnswerStep("chip_tapped", { platform: "more" })}
          >
            +{rest} more
          </Link>
        )}
      </div>
    </div>
  );
}
