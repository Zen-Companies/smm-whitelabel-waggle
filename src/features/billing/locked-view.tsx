"use client";

import { useActionState } from "react";
import { BeeBody } from "@/components/app/bee";
import type { LockedCopy } from "./access";
import { choosePlan, restartPlan, type PlanActionState } from "./plan-actions";

// The locked screen (board B, "No Free plan", approved 30 Nov): a new organization without a free
// month or a plan, on every dashboard and setup page. "Start your free month to use Waggle" with
// Start my free month / Choose Team instead / Sign out; after an unpaid free month, "Your free
// month has ended." with Start Solo · $49. Each button opens Stripe as the plan cards do (never by
// itself, 30 Nov: right after sign-up the picked plan waits on Start my free month); backing
// out of Stripe comes back here quietly. Feedback in place, no toasts (design.md §4).

export function PlanForm({
  orgId,
  plan,
  label,
  back,
  primary,
  restart,
  reason,
}: {
  orgId: string;
  plan: string;
  label: string;
  /** This page: Stripe comes back here (the success pop-up opens over it). */
  back: string;
  primary: boolean;
  /** After a free month or plan ended: pay the failed invoice, or a new checkout. */
  restart: boolean;
  /** Where Stripe's success lands: `started` opens Free month started (card-first, 30 Nov). */
  reason?: string;
}) {
  const [state, run, pending] = useActionState<PlanActionState, FormData>(
    restart ? restartPlan : choosePlan,
    {},
  );
  return (
    <form action={run} className="flex w-full flex-col gap-1.5">
      <input type="hidden" name="orgId" value={orgId} />
      <input type="hidden" name="plan" value={plan} />
      <input type="hidden" name="interval" value="month" />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="reason" value={reason ?? (plan === "solo" ? "nudge" : "team")} />
      <input type="hidden" name="cancel" value="quiet" />
      <button
        type="submit"
        disabled={pending}
        data-busy={pending || undefined}
        className={
          primary
            ? "bg-honey hover:bg-honey-hover text-ink min-h-12 w-full rounded-xl px-4 text-[15px] font-bold transition disabled:opacity-60"
            : "border-line-strong bg-surface hover:bg-subtle text-ink min-h-11 w-full rounded-xl border px-4 text-sm font-semibold transition disabled:opacity-60"
        }
      >
        {pending ? "Opening…" : label}
      </button>
      {state.error && !pending && (
        <span role="alert" className="text-danger text-center text-xs">
          {state.error}
        </span>
      )}
    </form>
  );
}

export function LockedView({
  orgId,
  copy,
  back,
  restart,
  signOut,
  children,
}: {
  orgId: string;
  copy: LockedCopy;
  back: string;
  restart: boolean;
  signOut: () => Promise<void>;
  /** Above the card: invites to a team. */
  children?: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-[460px] flex-col gap-4 px-4 py-10 md:py-16">
      {children}
      <section
        aria-labelledby="locked-title"
        className="card flex flex-col items-center gap-4 px-6 py-8 text-center"
      >
        <span
          aria-hidden
          className="bg-honey-tint grid size-16 place-items-center rounded-full shadow-[inset_0_0_0_1px_var(--honey-border)]"
        >
          <svg width="40" height="27" viewBox="0 0 24 16">
            <BeeBody />
          </svg>
        </span>
        <div className="flex flex-col gap-2">
          <h1
            id="locked-title"
            className="font-display m-0 text-[24px] leading-[1.2] font-semibold"
          >
            {copy.title}
          </h1>
          <p className="text-ink-2 m-0 text-[15px]">{copy.body}</p>
        </div>
        {copy.primary && (
          <PlanForm
            orgId={orgId}
            plan={copy.primary.plan}
            label={copy.primary.label}
            back={back}
            primary
            restart={restart}
          />
        )}
        {copy.secondary && (
          <PlanForm
            orgId={orgId}
            plan={copy.secondary.plan}
            label={copy.secondary.label}
            back={back}
            primary={false}
            restart={restart}
          />
        )}
        {copy.note && <p className="text-ink-3 m-0 text-[13px]">{copy.note}</p>}
        <form action={signOut}>
          <button
            type="submit"
            className="text-ink-2 hover:text-ink min-h-11 text-[13.5px] font-semibold underline"
          >
            Sign out
          </button>
        </form>
      </section>
    </main>
  );
}
