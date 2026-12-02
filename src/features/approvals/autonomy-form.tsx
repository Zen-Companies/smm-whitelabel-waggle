"use client";

import { Check } from "lucide-react";
import { useActionState, useRef, useState } from "react";
import { BeeBody } from "@/components/app/bee";
import { UpgradeLink } from "@/features/billing/client";
import { updateAutonomyMode, type AutonomyFormState } from "./actions";
import { MODE_LABELS, modeDescription, modesFor, type SettableCategory } from "./autonomy";
import type { AutonomyMode } from "./policy";

/**
 * One category's reply mode as a segmented control (docs/design.md §3: Off / Ask me first /
 * Auto-reply; unclear messages and complaints have no Auto-reply, 2 Dec). Saves on change; the
 * result shows in place, never as a toast.
 */
export function AutonomyForm({
  category,
  label,
  hint,
  mode,
  autoAllowed = true,
  justOn = false,
}: {
  category: SettableCategory;
  label: string;
  hint: string;
  mode: AutonomyMode;
  /** Free approves every reply (19 Nov): Auto-reply shows, locked. */
  autoAllowed?: boolean;
  /** Switched on for this kind just now, after paying (Playbook round 2): says so in place. */
  justOn?: boolean;
}) {
  const [state, action, pending] = useActionState<AutonomyFormState, FormData>(
    updateAutonomyMode,
    {},
  );
  const [value, setValue] = useState(mode);
  // A refused save goes back to what's stored, so the switch never shows a mode that isn't on.
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state.error) setValue(mode);
  }
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form ref={formRef} action={action} className="@container p-5">
      <input type="hidden" name="category" value={category} />
      <fieldset className="grid grid-cols-1 items-center gap-x-6 gap-y-3 @xl:grid-cols-[minmax(0,1fr)_auto]">
        <legend className="sr-only">{label}</legend>
        <span className="flex flex-col" aria-hidden>
          <span className="font-semibold">{label}</span>
          <span className="text-ink-2 text-sm">
            {hint} {modeDescription(category, value)}
          </span>
        </span>
        <span className="segmented justify-self-start" role="radiogroup" aria-label={label}>
          {modesFor(category).map((m) =>
            m === "auto" && !autoAllowed ? (
              // Free (23 Nov): the locked mode opens the Worker Bee pop-up for this kind. Fully
              // legible, with the plan bee pill naming the plan it comes with (Walter's
              // playbook, tap 10, 25 Nov; the same pill as setup's Reply on its own).
              <UpgradeLink
                key={m}
                reason="auto_reply"
                extra={{ topic: category }}
                aria-label={`${MODE_LABELS[m]}, comes with Solo`}
                className="gap-1.5"
              >
                {MODE_LABELS[m]}
                <span className="bg-honey-tint text-ink border-honey-border inline-flex items-center gap-1 rounded-full border px-2 py-px text-[11px] font-semibold">
                  <svg width="14" height="10" viewBox="0 0 24 16" aria-hidden>
                    <BeeBody flutter={false} />
                  </svg>
                  Solo
                </span>
              </UpgradeLink>
            ) : (
              <label key={m} data-active={value === m || undefined}>
                <input
                  type="radio"
                  name="mode"
                  value={m}
                  checked={value === m}
                  onChange={() => {
                    setValue(m);
                    // Save right away.
                    queueMicrotask(() => formRef.current?.requestSubmit());
                  }}
                  className="sr-only"
                />
                {MODE_LABELS[m]}
              </label>
            ),
          )}
        </span>
      </fieldset>
      {justOn && !pending && !state.saved && !state.error && value === "auto" && (
        <p role="status" className="meta text-ink-2 mt-2 flex items-center gap-1">
          <Check className="text-success size-4" strokeWidth={1.75} aria-hidden />
          Saved · Worker Bee answers {label.toLowerCase()} now. Change it here any time.
        </p>
      )}
      {(pending || state.saved) && (
        <p className="meta mt-2 flex items-center gap-2">
          {pending ? (
            "Saving…"
          ) : (
            <span role="status" className="text-ink-2 inline-flex items-center gap-1">
              <Check className="text-success size-4" strokeWidth={1.75} aria-hidden />
              Saved
            </span>
          )}
        </p>
      )}
      {state.error && (
        <p role="alert" className="text-danger mt-2 text-sm">
          {state.error}
        </p>
      )}
    </form>
  );
}
