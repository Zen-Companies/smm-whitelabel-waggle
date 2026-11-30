"use client";

import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { BeeBody } from "@/components/app/bee";
import { PlanForm } from "./locked-view";
import { DEMO_SEEN_COOKIE, withDemoSeen, type StartScreenCopy } from "./start-screen";
import { WaggleDemo } from "./waggle-demo";

// Card-first onboarding, before the card (board "Card-first onboarding", approved 30 Nov): the
// Owner's locked screen right after sign-up. First "Waggle in 10 seconds" (once per login: the
// cookie remembers it as soon as it shows, so another locked page goes straight here), then
// "Start your free month": the plan box, the three promises, "Why a card?", Start my free month
// (Stripe opens only on this tap; its success opens Free month started), Choose Team/Solo instead
// (switches the box in place), Sign out. Feedback in place, no toasts (design.md §4).

const YEAR_S = 60 * 60 * 24 * 365;

function rememberSeen(userId: string) {
  try {
    const now = document.cookie
      .split("; ")
      .find((c) => c.startsWith(`${DEMO_SEEN_COOKIE}=`))
      ?.slice(DEMO_SEEN_COOKIE.length + 1);
    const value = withDemoSeen(now ? decodeURIComponent(now) : null, userId);
    document.cookie = `${DEMO_SEEN_COOKIE}=${encodeURIComponent(value)}; path=/; max-age=${YEAR_S}; samesite=lax`;
  } catch {
    // Blocked cookies: the demo just shows again next time.
  }
}

export function StartScreenView({
  orgId,
  userId,
  copy,
  back,
  otherHref,
  demo,
  signOut,
  children,
}: {
  orgId: string;
  userId: string;
  copy: StartScreenCopy;
  /** Where Stripe comes back to (cancel: this screen; success: Free month started). */
  back: string;
  /** This page with the other plan picked (Choose Team instead), or null. */
  otherHref: string | null;
  /** Show "Waggle in 10 seconds" first (not seen by this login yet). */
  demo: boolean;
  signOut: () => Promise<void>;
  /** Above the card: invites to a team. */
  children?: React.ReactNode;
}) {
  const [showDemo, setShowDemo] = useState(demo);
  useEffect(() => {
    if (demo) rememberSeen(userId);
  }, [demo, userId]);

  return (
    <main className="mx-auto flex w-full max-w-[460px] flex-col gap-4 px-4 py-8 md:py-14">
      {children}
      {showDemo ? (
        <WaggleDemo startLabel={copy.primary} onDone={() => setShowDemo(false)} />
      ) : (
        <section
          aria-labelledby="start-title"
          className="card part-in flex flex-col gap-4 px-5 py-7 sm:px-6"
        >
          <div className="flex flex-col items-center gap-2 text-center">
            <span
              aria-hidden
              className="bg-honey-tint grid size-14 place-items-center rounded-full shadow-[inset_0_0_0_1px_var(--honey-border)]"
            >
              <svg width="34" height="23" viewBox="0 0 24 16">
                <BeeBody flutter={false} />
              </svg>
            </span>
            <span className="text-ink-2 text-[14px]">{copy.hello}</span>
            <h1
              id="start-title"
              className="font-display m-0 text-[24px] leading-[1.2] font-semibold"
            >
              {copy.title}
            </h1>
          </div>

          <div className="border-honey-border bg-honey-tint flex flex-col gap-0.5 rounded-xl border px-4 py-3">
            <b className="text-[15px] font-semibold">{copy.planLine}</b>
            <span className="text-ink-2 text-[13.5px]">{copy.limits}</span>
            <span className="text-[14px] font-semibold">{copy.price}</span>
          </div>

          <ul className="flex flex-col gap-1.5 text-[14px]">
            {copy.ticks.map((t) => (
              <li key={t} className="flex items-start gap-2">
                <Check className="text-success mt-0.5 size-4 shrink-0" aria-hidden />
                {t}
              </li>
            ))}
          </ul>

          <p className="text-ink-2 m-0 text-[13.5px]">
            <b className="text-ink font-semibold">Why a card?</b> {copy.why}
          </p>

          <PlanForm
            orgId={orgId}
            plan={copy.plan}
            label={copy.primary}
            back={back}
            primary
            restart={false}
            reason="started"
          />
          <div className="flex flex-col items-center gap-1">
            {copy.other && otherHref && (
              // A full page load: the gate lives in the layout, which a soft navigation keeps.
              <a
                href={otherHref}
                className="text-ink hover:text-ink-2 inline-flex min-h-10 items-center text-[14px] font-semibold underline"
              >
                {copy.other.label}
              </a>
            )}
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
      )}
    </main>
  );
}
