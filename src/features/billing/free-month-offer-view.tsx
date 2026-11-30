"use client";

import { Check, CircleAlert } from "lucide-react";
import { BeeBody } from "@/components/app/bee";
import { cn } from "cn";
import type { OfferCopy } from "./free-month-offer";
import { PlanForm } from "./locked-view";

// /plan as the free-month offer (board "Quick tour in the Inbox before the card", approved 1 Dec):
// the end of the tour, before the card. "✓ Tour done · Now do this with your real customers",
// Solo and Team side by side (the plan picked at sign-up highlighted), "$0 today · $49 on <date>",
// Start my free month (Stripe opens only on this tap, #125's card check on the way back), the
// three ticks and "Why a card?". A refused card (#125) is said in place with Use another card.
// "See the tour again" and Sign out. Feedback in place, no toasts (design.md §4).

export function FreeMonthOfferView({
  orgId,
  copy,
  back,
  tourHref,
  signOut,
  children,
}: {
  orgId: string;
  copy: OfferCopy;
  /** Where Stripe comes back to (success: Free month started on /welcome). */
  back: string;
  /** "See the tour again" (/inbox?tour=1, the pick kept). */
  tourHref: string;
  signOut: () => Promise<void>;
  /** Above the offer: invites to a team. */
  children?: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-4 py-6 md:px-8 md:py-10">
      {children}
      <section aria-labelledby="offer-title" className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <span className="text-success inline-flex items-center gap-1.5 text-[14px] font-semibold">
            ✓ {copy.done} ·
            <svg width="22" height="15" viewBox="0 0 24 16" aria-hidden>
              <BeeBody flutter={false} />
            </svg>
          </span>
          <h1
            id="offer-title"
            className="font-display m-0 text-[26px] leading-[1.15] font-semibold md:text-[32px]"
          >
            {copy.title}
          </h1>
          <p className="text-ink-2 m-0 text-[15px] md:text-base">{copy.body}</p>
        </div>

        {copy.refused && (
          <div role="alert" className="danger-box flex items-start gap-2.5">
            <CircleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden />
            <p className="m-0">
              <b className="font-semibold">{copy.refused.title}</b> {copy.refused.body}{" "}
              {copy.refused.note}
            </p>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {copy.cards.map((c) => (
            <div
              key={c.plan}
              className={cn(
                "bg-surface flex flex-col gap-1.5 rounded-[18px] p-5",
                c.highlighted ? "border-honey border-2" : "border-line border",
                // Phones: the highlighted plan first.
                c.highlighted ? "order-first sm:order-none" : "",
              )}
            >
              {c.badge && (
                <span className="bg-honey-tint text-honey-text self-start rounded-full px-2.5 py-0.5 text-xs font-bold">
                  {c.badge}
                </span>
              )}
              <b className="font-display text-[20px] font-semibold">{c.name}</b>
              <span className="text-ink-2 text-[14px]">{c.limits}</span>
              <b className="text-[15px] font-semibold">{c.price}</b>
              <div className="mt-2">
                <PlanForm
                  orgId={orgId}
                  plan={c.plan}
                  label={c.label}
                  back={back}
                  primary={c.highlighted}
                  restart={false}
                  reason="started"
                />
              </div>
            </div>
          ))}
        </div>

        <ul className="flex flex-col gap-1.5 text-[14px] sm:flex-row sm:flex-wrap sm:gap-x-5">
          {copy.ticks.map((t) => (
            <li key={t} className="flex items-start gap-2">
              <Check className="text-success mt-0.5 size-4 shrink-0" aria-hidden />
              {t}
            </li>
          ))}
        </ul>

        <p className="border-line bg-surface text-ink-2 m-0 rounded-[14px] border px-4 py-3 text-[14px]">
          <b className="text-ink font-semibold">Why a card?</b> {copy.why}
        </p>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          {/* A full page load: the tour lives in the layout, which a soft navigation keeps. */}
          <a
            href={tourHref}
            className="text-ink hover:text-ink-2 inline-flex min-h-10 items-center text-[14px] font-semibold underline"
          >
            See the tour again
          </a>
          <form action={signOut}>
            <button
              type="submit"
              className="text-ink-2 hover:text-ink min-h-10 text-[13.5px] font-semibold underline"
            >
              Sign out
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
