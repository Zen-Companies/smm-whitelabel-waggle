"use client";

import Link from "next/link";
import { useRef } from "react";
import { Check, Lock } from "lucide-react";
import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
import { answerNowLabel, metaRule, missedNumbers } from "./dms-path";
import { MarkMissedSeen } from "./missed-seen";
import { ScanTop } from "./scan-view";
import { PRIMARY } from "./setup-frame";
import { TrustBand } from "./onboarding-steps";

// Combined onboarding, part 2 (approved 5 Dec): Walter's 5 "What you missed" on the DMs path. The
// red Locked band first (past the platform's 24-hour reply window), then what can still be
// answered, then where else customers may be waiting. No price. Numbers from the read.

/** Where "Answer these N now" opens: Walter's 6, Answer them. */
export const ANSWER_HREF = "/setup/answer";
/** The plan page worded for adding accounts (Walter's 8). */
export const DMS_PLAN_FROM = "dms";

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
  const rule = useRef<HTMLDialogElement>(null);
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
                  className="link-inline cursor-pointer"
                  onClick={() => rule.current?.showModal()}
                >
                  Meta’s 24-hour rule
                </button>
              )}
            </span>
          </span>
        </div>
      )}

      <div className="border-line bg-surface flex flex-col gap-3 rounded-2xl border p-4">
        <p className="text-[14.5px] font-semibold">You have Waggle now. You can still answer:</p>
        <div className="grid grid-cols-2 gap-2.5">
          <Tile
            n={n.dms}
            text={closeToday ? "messages that close today" : "messages with no reply"}
          />
          <Tile n={n.comments} text="comments with no reply" />
        </div>
      </div>

      {shown.length > 0 && (
        <div className="border-honey-border bg-honey-tint flex flex-col gap-2.5 rounded-2xl border p-4">
          <p className="text-[13.5px]">
            <b className="font-semibold">Waggle only checked {platform}.</b> Customers may be
            waiting here too:
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {shown.map((m) => (
              <Link
                key={m.platform}
                href={planHref(m.platform)}
                aria-label={`Add ${m.label}`}
                className="border-line bg-surface hover:border-honey inline-flex size-10 items-center justify-center rounded-xl border"
              >
                <PlatformMark platform={m.platform} size={24} />
              </Link>
            ))}
            {more.length > shown.length && (
              <Link
                href={planHref()}
                className="text-ink-2 hover:text-ink px-1 text-sm font-semibold"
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

      <div className="border-line bg-page sticky bottom-0 z-10 -mx-4 mt-auto flex flex-col items-stretch gap-2 border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        {n.answerable > 0 && (
          <Link href={ANSWER_HREF} className={cn(PRIMARY, "no-underline")}>
            {answerNowLabel(n.answerable)}
          </Link>
        )}
        <Link href={planHref()} className={SECONDARY}>
          Skip, add another account
        </Link>
        <TrustBand>Secure. Nothing is ever sent without your OK.</TrustBand>
      </div>
      <MetaRuleBox dialog={rule} />
    </div>
  );
}

function Tile({ n, text }: { n: number; text: string }) {
  return (
    <div className="border-success/25 bg-success-soft flex flex-col gap-0.5 rounded-xl border p-3">
      <b className="text-success font-display text-[28px] leading-none font-semibold tabular-nums">
        {n}
      </b>
      <span className="text-ink-2 text-[13px] leading-snug">{text}</span>
    </div>
  );
}

/** Meta's 24-hour rule, in place (a box, never a new page). */
function MetaRuleBox({ dialog }: { dialog: React.RefObject<HTMLDialogElement | null> }) {
  const close = () => dialog.current?.close();
  return (
    <dialog
      ref={dialog}
      aria-labelledby="dms-rule-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="bg-surface border-line text-ink m-auto w-[calc(100%-32px)] max-w-[440px] rounded-[18px] border p-0 shadow-[0_12px_32px_rgba(23,20,15,0.14)] backdrop:bg-[rgba(23,20,15,0.3)]"
    >
      <div className="flex flex-col gap-3 p-6">
        <h2 id="dms-rule-title" className="font-display text-[22px] leading-tight font-semibold">
          Meta’s 24-hour rule
        </h2>
        <p className="text-ink-2 text-[15px]">
          On Instagram and Facebook, a business can answer a DM only within 24 hours of the
          customer’s last message. After that the chat is locked, unless the customer writes again.
        </p>
        <div>
          <button type="button" className={PRIMARY} onClick={close} autoFocus>
            Got it
          </button>
        </div>
      </div>
    </dialog>
  );
}
