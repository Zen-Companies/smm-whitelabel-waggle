"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Check } from "lucide-react";
import { cn } from "cn";
import { Switch } from "@/components/app/switch";
// The client-safe part of automations (its barrel re-exports server-only code).
import {
  decideSuggestionsAction,
  type AutomationSuggestion,
  type SuggestionsScreen,
} from "@/features/automations/client";
import { PRIMARY, QUIET, ScreenTitle } from "./setup-frame";

// Automations round 2, screen 1 (board "Automations, round 2: one answer vs per post", approved
// 9 Dec): after "Here's what Waggle found", on both paths, up to 3 things Waggle can do on its
// own, picked from the read. Each starts as the board says (the giveaway off), its message can be
// changed in place (Edit), and "Switch on N" makes them; "Not now" skips. The prices line is a ✓:
// Waggle's replies already answer from the post asked on. No-card start: switching on needs the
// free month (decision 4), said in place.
// Onboarding PB (owner, 11 Dec): a clear intro ("Some replies can go out on their own"), the
// buttons Switch on · Not now and where to find them later; skipped with nothing to switch on.

export interface OnItsOwnProps {
  screen: SuggestionsScreen;
  /** The Zernio account the read was of. */
  accountId: string;
  /** The free month's checkout, coming back to setup (no-card start). */
  trialHref: string;
  /** The step bar and "<platform> connected" on top. */
  top?: React.ReactNode;
  /** Decided: how many were switched on (0 for Not now). */
  onDone: (on: number) => void;
}

type Row = AutomationSuggestion & { editing: boolean };

export function OnItsOwnView({ screen, accountId, trialHref, top, onDone }: OnItsOwnProps) {
  const [rows, setRows] = useState<Row[]>(() =>
    screen.suggestions.map((s) => ({ ...s, editing: false })),
  );
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [needsTrial, setNeedsTrial] = useState(false);
  const on = rows.filter((r) => r.on && r.message.trim());
  const change = (i: number, patch: Partial<Row>) =>
    setRows((list) => list.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const decide = (decision: "on" | "not_now") =>
    start(async () => {
      setError(null);
      const r = await decideSuggestionsAction({
        decision,
        accountId,
        picks:
          decision === "on" ? on.map((x) => ({ kind: x.kind, message: x.message.trim() })) : [],
      }).catch(() => ({ ok: false as const, error: "Couldn't save. Try again." }));
      if (r.ok) {
        onDone(r.on);
        return;
      }
      if ("needsTrial" in r && r.needsTrial) setNeedsTrial(true);
      else setError(("error" in r && r.error) || "Couldn't save. Try again.");
    });

  return (
    <div className="mx-auto flex w-full max-w-[608px] flex-1 flex-col gap-4">
      {top}
      <ScreenTitle
        title="Some replies can go out on their own"
        sub="When someone comments a word like WIN or MENU, Waggle can message them right away, using only the words you choose. No AI involved."
      />
      <ul className="border-line bg-surface divide-line flex flex-col divide-y overflow-hidden rounded-xl border">
        {rows.map((r, i) => (
          <li key={r.kind} className="flex items-start gap-3 px-4 py-3.5">
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              {r.why && (
                <span className="text-honey-text text-[12.5px] font-semibold">{r.why}</span>
              )}
              <b className="text-[15px] font-semibold">{r.title}</b>
              {r.editing ? (
                <span className="flex flex-col gap-1.5">
                  <label className="sr-only" htmlFor={`suggest-${r.kind}`}>
                    The message they get
                  </label>
                  <textarea
                    id={`suggest-${r.kind}`}
                    rows={3}
                    maxLength={900}
                    value={r.message}
                    onChange={(e) => change(i, { message: e.target.value })}
                    className="field py-2 text-[14px]"
                  />
                  <button
                    type="button"
                    className="action-link self-start text-[13px]"
                    onClick={() => change(i, { editing: false })}
                  >
                    Done
                  </button>
                </span>
              ) : (
                <span className="bg-subtle text-ink-2 rounded-lg px-2.5 py-1.5 text-[13.5px]">
                  &ldquo;{r.message}&rdquo;
                </span>
              )}
              <span className="text-ink-3 text-[12.5px]">
                {r.where} ·{" "}
                <button
                  type="button"
                  className="action-link text-[12.5px]"
                  onClick={() => change(i, { editing: !r.editing })}
                >
                  Edit
                </button>
              </span>
            </span>
            <Switch
              type="button"
              on={r.on}
              label={r.title}
              className="mt-0.5"
              disabled={pending}
              onClick={() => change(i, { on: !r.on })}
            />
          </li>
        ))}
        {screen.price && (
          <li className="flex items-start gap-3 px-4 py-3.5">
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-honey-text text-[12.5px] font-semibold">
                {screen.price.why}
              </span>
              <b className="text-[15px] font-semibold">
                Waggle answers each one from the post they asked on
              </b>
              <span className="text-ink-3 text-[12.5px]">
                Already part of Waggle&apos;s replies: nothing to switch on.
              </span>
            </span>
            <Check className="text-success mt-0.5 size-5 shrink-0" strokeWidth={2.4} aria-hidden />
          </li>
        )}
      </ul>
      {needsTrial && (
        <p role="status" className="text-ink-2 text-[13.5px]">
          Switching these on comes with your free month.{" "}
          <Link href={trialHref} className="action-link">
            Start your free month
          </Link>
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      <div className="border-line bg-page sticky bottom-0 z-10 -mx-4 mt-auto flex flex-col gap-1.5 border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            className={QUIET}
            disabled={pending}
            onClick={() => decide("not_now")}
          >
            Not now
          </button>
          <button
            type="button"
            className={cn(PRIMARY, "min-w-[140px]")}
            disabled={pending || on.length === 0}
            onClick={() => decide("on")}
          >
            Switch on
          </button>
        </div>
        <p className="text-ink-3 text-right text-[12.5px]">
          You can set these up anytime in Teach Waggle → Automations.
        </p>
      </div>
    </div>
  );
}

/** The next screen's line once some were switched on: "✓ 2 automations are on". */
export function SwitchedOnLine({ on }: { on: number }) {
  return (
    <p className="text-success mx-auto inline-flex w-full max-w-[608px] items-center gap-1.5 text-[13px] font-semibold">
      <Check className="size-4" strokeWidth={2.4} aria-hidden />
      {on === 1 ? "1 automation is on" : `${on} automations are on`}
    </p>
  );
}
