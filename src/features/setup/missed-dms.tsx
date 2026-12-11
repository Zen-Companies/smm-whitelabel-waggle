"use client";

import Link from "next/link";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Check, Lock } from "lucide-react";
import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
import { ANSWER_HREF, answerNowLabel, DMS_PLAN_FROM, metaRule, missedNumbers } from "./dms-path";
import { MarkMissedSeen } from "./missed-seen";
import { ScanTop } from "./scan-view";
import { Sheet } from "@/components/app/sheet";
import { checkoutPageHref } from "@/features/billing/client";
import { AddPlatformSheet } from "./add-platform-sheet";
import { PRIMARY, StatStrip } from "./setup-frame";

// Combined onboarding, part 2 (approved 5 Dec): Walter's 5 "What you missed" on the DMs path. The
// red Locked band first (past the platform's 24-hour reply window), then what can still be
// answered, then where else customers may be waiting. No price. Numbers from the read.

const SECONDARY =
  "border-line-strong bg-surface hover:border-honey text-ink inline-flex min-h-11 items-center justify-center rounded-xl border px-4 text-sm font-semibold no-underline";

export function MissedDms({
  firstName,
  brandName,
  platformId,
  platform,
  locked,
  dms,
  comments,
  closeToday,
  more,
  onFree,
}: {
  firstName: string;
  brandName: string | null;
  platformId: string;
  platform: string;
  locked: number;
  /** DMs that can still be answered (inside the window). */
  dms: number;
  comments: number;
  /** The DMs tile says "close today" (Meta's window), else "with no reply". */
  closeToday: boolean;
  /** Places not connected yet, in the pitch's order. */
  more: { platform: string; label: string }[];
  /** Free: the other places and Skip open the plan page; else Connect. */
  onFree: boolean;
}) {
  const n = missedNumbers({ locked, dms, comments });
  const [ruleOpen, setRuleOpen] = useState(false);
  const [adding, setAdding] = useState<{ platform: string; label: string } | null>(null);
  const planHref = (p?: string) =>
    onFree
      ? `/connect-more?from=${DMS_PLAN_FROM}${p ? `&connect=${encodeURIComponent(p)}` : ""}`
      : "/connect?all=1";
  const shown = more.slice(0, 4);
  return (
    <div className="mx-auto flex w-full max-w-[608px] flex-1 flex-col gap-4">
      <ScanTop platformId={platformId} platform={platform} third="Answer them" />
      {onFree && <MarkMissedSeen waiting={n.answerable} visit="first" />}
      <div className="flex flex-col gap-1.5">
        <h1 className="font-display text-[24px] leading-tight font-semibold md:text-[28px]">
          {firstName}, here&apos;s what you missed
        </h1>
        <p className="text-ink-2 inline-flex items-center gap-1.5 text-[13.5px]">
          <PlatformMark platform={platformId} size={18} />
          Last 30 days on {platform}
          {brandName ? ` · ${brandName}` : ""}
        </p>
      </div>

      {n.locked > 0 && (
        <div className="border-danger-border bg-danger-soft flex items-start gap-4 rounded-2xl border p-4">
          <span className="flex flex-col items-start gap-1">
            <b className="text-danger font-display text-[40px] leading-none font-bold tabular-nums">
              {n.locked}
            </b>
            <span className="text-danger flex items-center gap-1 text-xs font-semibold tracking-wide uppercase">
              <Lock className="size-3.5" aria-hidden /> Locked
            </span>
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <b className="text-danger text-[15px] font-semibold">
              {n.locked === 1
                ? "A message you can’t answer anymore"
                : "Messages you can’t answer anymore"}
            </b>
            <span className="text-ink-2 text-[13.5px]">
              They waited over 24 hours.{" "}
              {metaRule(platformId) && (
                <button
                  type="button"
                  // HIG pass (7 Dec): reads as a link, with a 44px tap area.
                  className="text-ink decoration-line-strong hover:decoration-ink -my-3 cursor-pointer py-3 font-semibold underline underline-offset-2"
                  onClick={() => setRuleOpen(true)}
                >
                  Meta’s 24-hour rule
                </button>
              )}
            </span>
          </span>
        </div>
      )}

      {/* HIG pass (7 Dec): the same summary strip as "Here's what Waggle found", numbers green. */}
      <div className="flex flex-col gap-2">
        <p className="text-[14.5px] font-semibold">You have Waggle now. You can still answer:</p>
        <StatStrip
          positive
          accent={null}
          label="You can still answer"
          stats={[
            {
              key: "dms",
              value: String(n.dms),
              label: closeToday ? "messages that close today" : "messages with no reply",
            },
            { key: "comments", value: String(n.comments), label: "comments with no reply" },
          ]}
        />
      </div>

      {shown.length > 0 && (
        <div className="border-honey-border bg-honey-tint flex flex-col gap-2.5 rounded-2xl border p-4">
          <p className="text-[13.5px]">
            <b className="font-semibold">Waggle only checked {platform}.</b> Customers may be
            waiting here too:
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {shown.map((m) =>
              onFree ? (
                // Owner, 7 Dec: a pop-up with Start my free month, not the plan page mid-path.
                <button
                  key={m.platform}
                  type="button"
                  onClick={() => setAdding(m)}
                  aria-label={`Add ${m.label}`}
                  className="border-line bg-surface hover:border-honey inline-flex size-11 cursor-pointer items-center justify-center rounded-xl border"
                >
                  <PlatformMark platform={m.platform} size={24} />
                </button>
              ) : (
                <Link
                  key={m.platform}
                  href={planHref(m.platform)}
                  aria-label={`Add ${m.label}`}
                  className="border-line bg-surface hover:border-honey inline-flex size-11 items-center justify-center rounded-xl border"
                >
                  <PlatformMark platform={m.platform} size={24} />
                </Link>
              ),
            )}
            {more.length > shown.length && (
              <Link
                href={planHref()}
                className="text-ink-2 hover:text-ink inline-flex min-h-11 items-center px-2 text-sm font-semibold"
              >
                + more
              </Link>
            )}
          </div>
        </div>
      )}

      <ul className="flex flex-col gap-1.5 text-[13.5px]">
        {[
          "Every message and comment in one inbox",
          "Replies written in your words, ready to send",
          "One post to every account at once",
        ].map((t) => (
          <li key={t} className="flex items-start gap-2">
            <Check className="text-success mt-0.5 size-4 shrink-0" strokeWidth={2.4} aria-hidden />
            {t}
          </li>
        ))}
      </ul>

      {/* HIG pass (7 Dec): pinned on a phone with only the two buttons; on a computer it ends the
          page (pinned, it cut through the cards). "Secure..." is a quiet line, not a box. */}
      <div className="border-line bg-page sticky bottom-0 z-10 -mx-4 mt-auto flex flex-col items-stretch gap-2 border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:static sm:mx-0 sm:border-t-0 sm:px-0 sm:pb-0">
        {n.answerable > 0 && (
          <Link href={ANSWER_HREF} className={cn(PRIMARY, "no-underline")}>
            {answerNowLabel(n.answerable)}
          </Link>
        )}
        {/* Onboarding P9: the plan page's ← Back comes back here (?back=setup). */}
        <Link href={onFree ? `${planHref()}&back=setup` : planHref()} className={SECONDARY}>
          Skip, add another account
        </Link>
        <p className="text-success flex items-center justify-center gap-1.5 text-[12px] font-medium">
          <Lock className="size-3.5" aria-hidden />
          Secure. Nothing is ever sent without your OK.
        </p>
      </div>
      {ruleOpen && <MetaRuleBox onClose={() => setRuleOpen(false)} />}
      {adding && (
        <AddPlatformSheet
          platform={adding.platform}
          label={adding.label}
          mode="dms"
          // Same as the DMs plan page's Start my free month: Connect your next account after.
          startHref={checkoutPageHref({
            plan: "solo",
            interval: "month",
            returnTo: `/setup/next-account?connect=${encodeURIComponent(adding.platform)}&`,
            cancelPath: "/setup",
            from: "dms",
          })}
          onClose={() => setAdding(null)}
        />
      )}
    </div>
  );
}

/** Meta’s 24-hour rule, in place (HIG pass, 7 Dec: the app's Sheet, a bottom sheet on a phone). */
// Into <body>: an animated (transformed) parent would trap a fixed sheet mid-screen. Only opened
// by a tap, so `document` exists.
function MetaRuleBox({ onClose }: { onClose: () => void }) {
  return createPortal(
    <Sheet labelledBy="dms-rule-title" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <h2 id="dms-rule-title" className="font-display text-[22px] leading-tight font-semibold">
          Meta’s 24-hour rule
        </h2>
        <p className="text-ink-2 text-[15px]">
          On Instagram and Facebook, a business can answer a DM only within 24 hours of the
          customer’s last message. After that the chat is locked, unless the customer writes again.
        </p>
        <button
          type="button"
          className={cn(PRIMARY, "w-full sm:w-auto sm:self-end")}
          onClick={onClose}
        >
          Got it
        </button>
      </div>
    </Sheet>,
    document.body,
  );
}
