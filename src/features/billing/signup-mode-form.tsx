"use client";

import { Check } from "lucide-react";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import type { SignupMode } from "./access";
import { saveNewSignupMode, type SignupModeState } from "./signup-mode-actions";

const CHOICES: { mode: SignupMode; label: string; line: string }[] = [
  {
    mode: "trial",
    label: "Solo free month (card)",
    line: "A card at sign-up, $0 today, then Solo. Free isn’t offered. 1 account until they pay.",
  },
  {
    mode: "free",
    label: "Free (as before)",
    line: "No card. New sign-ups start on Free, with its limits and pop-ups.",
  },
];

/** Staff → Switches: "New sign-ups start on" (no Free plan, 30 Nov). Feedback in place. */
export function SignupModeForm({ initial }: { initial: SignupMode }) {
  const [state, run, pending] = useActionState<SignupModeState, FormData>(saveNewSignupMode, {});
  return (
    <form action={run} className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">New sign-ups start on</legend>
        {CHOICES.map((c) => (
          <label
            key={c.mode}
            className="border-line has-[:checked]:border-honey-border has-[:checked]:bg-honey-tint flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-2.5"
          >
            <input
              type="radio"
              name="mode"
              value={c.mode}
              defaultChecked={initial === c.mode}
              className="accent-ink mt-1"
            />
            <span className="flex flex-col">
              <span className="text-sm font-semibold">{c.label}</span>
              <span className="text-ink-3 text-[13px]">{c.line}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="meta">
        Only new sign-ups from now on. Businesses already in Waggle keep what they started on.
        Changes are kept with who made them.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        {state.saved && (
          <span role="status" className="text-success inline-flex items-center gap-1.5 text-sm">
            <Check className="size-4" aria-hidden /> {state.saved}
          </span>
        )}
        {state.error && (
          <p role="alert" className="text-danger text-sm">
            {state.error}
          </p>
        )}
      </div>
    </form>
  );
}
