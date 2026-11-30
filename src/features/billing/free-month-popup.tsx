"use client";

import { useActionState, useRef, useState } from "react";
import { BeeBody } from "@/components/app/bee";
import { type FreeMonthAccountsCopy } from "./access";
import type { CarryOnActions, CarryOnPlan } from "./carry-on";
import { CarryOnLine } from "./checkout-success";
import { endFreeMonthNow, openBillingPortal, type PlanActionState } from "./plan-actions";
import { Sheet } from "./upgrade-popup";

// A 2nd account during a new organization's free month (board C, "No Free plan", approved 30
// Nov): the free month includes 1 account; "Start Solo now · $49" ends the free days and charges
// the card the free month started with, right here (no checkout page). Once paid, the tapped
// connect carries on by itself (Playbook round 2), with "Stay here instead". A decline says so in
// place with a way to update the card. No toasts (design.md §4).

export function FreeMonthPopup({
  orgId,
  isOwner,
  stripeReady,
  copy,
  back,
  carryOn,
  actions,
  onClose,
  onDone,
}: {
  orgId: string;
  isOwner: boolean;
  stripeReady: boolean;
  copy: FreeMonthAccountsCopy;
  /** This page without the pop-up's parameters (the connect comes back here). */
  back: string;
  carryOn: CarryOnPlan | null;
  actions: CarryOnActions;
  onClose: () => void;
  /** After paying: close and read the new plan. */
  onDone: () => void;
}) {
  // One key per confirm (made on the first tap, in the browser): a double tap charges once.
  const nonce = useRef<string | null>(null);
  const [state, run, pending] = useActionState<PlanActionState, FormData>(
    async (prev, formData) => {
      nonce.current ??= crypto.randomUUID();
      formData.set("nonce", nonce.current);
      const r = await endFreeMonthNow(prev, formData);
      // A decline needs a new key, so the next try is a new charge attempt.
      if (r.fresh) nonce.current = null;
      return r;
    },
    {},
  );
  const [portal, openPortal, opening] = useActionState<PlanActionState, FormData>(
    openBillingPortal,
    {},
  );
  const [stayed, setStayed] = useState(false);

  if (state.done) {
    return (
      <Sheet labelledBy="free-month-title" onClose={onDone}>
        <div className="flex flex-col gap-3 sm:mt-3">
          <div className="flex flex-col items-center gap-1 text-center">
            <svg width="40" height="27" viewBox="0 0 24 16" aria-hidden>
              <BeeBody flutter={false} />
            </svg>
            <h2
              id="free-month-title"
              className="font-display m-0 text-[24px] leading-[1.15] font-semibold"
            >
              {copy.success}
            </h2>
            <span className="text-ink-2 text-[13px]" role="status">
              Paid today. It renews from today, and you can connect more accounts now.
            </span>
          </div>
          {carryOn && !stayed ? (
            <CarryOnLine
              plan={carryOn}
              actions={actions}
              back={back}
              onDone={onDone}
              onStay={() => setStayed(true)}
            />
          ) : (
            <button
              type="button"
              onClick={onDone}
              className="bg-honey hover:bg-honey-hover text-ink min-h-11 rounded-xl px-4 text-sm font-bold transition"
            >
              Done
            </button>
          )}
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet labelledBy="free-month-title" onClose={onClose}>
      <div className="flex flex-col gap-3 sm:mt-2">
        <span className="border-honey-border bg-honey-tint text-honey-text w-fit rounded-full border px-2.5 py-0.5 text-[11.5px] font-bold">
          {copy.top}
        </span>
        <div className="flex flex-col gap-1.5">
          <h2
            id="free-month-title"
            className="font-display m-0 text-[21px] leading-[1.2] font-bold"
          >
            {copy.title}
          </h2>
          <p className="text-ink-2 m-0 text-[13.5px]">
            {copy.body.map((s, i) =>
              s.bold ? (
                <b key={i} className="text-ink">
                  {s.text}
                </b>
              ) : (
                <span key={i}>{s.text}</span>
              ),
            )}
          </p>
        </div>
        {!isOwner ? (
          <p className="text-ink-2 m-0 text-center text-[13px]">
            Ask your organization’s Owner to start the plan.
          </p>
        ) : !stripeReady ? (
          <p className="meta m-0 text-center">Paid plans aren’t set up on this server yet.</p>
        ) : (
          <form action={run} className="flex flex-col gap-[7px]">
            <input type="hidden" name="orgId" value={orgId} />
            <button
              type="submit"
              disabled={pending}
              data-busy={pending || undefined}
              className="bg-honey hover:bg-honey-hover text-ink min-h-11 rounded-xl px-4 text-sm font-bold transition disabled:opacity-60"
            >
              {pending ? "Paying…" : copy.cta}
            </button>
            {state.error && !pending && (
              <span role="alert" className="text-danger text-center text-xs">
                {state.error}
              </span>
            )}
          </form>
        )}
        {isOwner && state.fresh && state.error && (
          <form action={openPortal} className="flex flex-col items-center">
            <input type="hidden" name="orgId" value={orgId} />
            <button
              type="submit"
              disabled={opening}
              className="action-link min-h-10 text-[13.5px] font-semibold"
            >
              {opening ? "Opening…" : "Update your card"}
            </button>
            {portal.error && (
              <span role="alert" className="text-danger text-center text-xs">
                {portal.error}
              </span>
            )}
          </form>
        )}
        <button
          type="button"
          onClick={onClose}
          className="text-ink-2 hover:text-ink min-h-10 self-center text-[13.5px] font-semibold underline"
        >
          {copy.keep}
        </button>
        {isOwner && <p className="text-ink-3 m-0 text-center text-xs">{copy.note}</p>}
      </div>
    </Sheet>
  );
}
