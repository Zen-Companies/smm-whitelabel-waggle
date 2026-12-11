"use client";

import { CirclePause, CirclePlay } from "lucide-react";
import { useActionState, useId, useState } from "react";
import { Sheet } from "@/components/app/sheet";
import { Button } from "@/components/ui/button";
import { setRepliesPaused, type PauseFormState } from "./actions";
import {
  PAUSE_BOX_TITLE,
  PAUSE_BUTTON,
  PAUSE_BUTTON_SHORT,
  PAUSE_TEXT,
  pauseChoices,
  pauseState,
  type PausePlace,
} from "./pause-choices";

/**
 * One place to stop everything going out (T27). Since the Teach redesign part 3 (decision 11),
 * the button opens three choices (Everything / Only Waggle's replies / Only automations): a
 * bottom sheet on a phone, a centred box on a computer (HIG). Turning back on works the same
 * way, and the button says what's paused. The state shows in place, never as a toast.
 */
export function PauseForm({
  paused,
  automationsPaused = false,
  place = "teach",
}: {
  paused: boolean;
  automationsPaused?: boolean;
  /**
   * The Automations page (board "RAutomationsPage", 11 Dec): while nothing is paused, only a
   * small "Pause…" button; "Only automations" comes first in the box. Paused, the same card.
   */
  place?: PausePlace;
}) {
  const [open, setOpen] = useState(false);
  // A saved choice closes the box; an error stays in it.
  const [state, action, pending] = useActionState<PauseFormState, FormData>(async (prev, data) => {
    const next = await setRepliesPaused(prev, data);
    if (!next.error) setOpen(false);
    return next;
  }, {});
  const titleId = useId();
  const now = pauseState({ replies: paused, automations: automationsPaused });
  const text = PAUSE_TEXT[now];

  const compact = place === "automations" && now === "none";
  const button = (
    <Button
      type="button"
      // The Automations page keeps its one honey button for New automation (design.md §9).
      variant={now !== "none" && place === "teach" ? "primary" : "secondary"}
      onClick={() => setOpen(true)}
      aria-haspopup="dialog"
    >
      {now !== "none" ? (
        <CirclePlay strokeWidth={1.75} aria-hidden />
      ) : (
        <CirclePause strokeWidth={1.75} aria-hidden />
      )}{" "}
      {compact ? PAUSE_BUTTON_SHORT : PAUSE_BUTTON[now]}
    </Button>
  );

  return (
    <div
      className={
        compact
          ? "flex flex-wrap items-center gap-2"
          : `card flex flex-wrap items-center justify-between gap-3 p-5 ${now !== "none" ? "border-honey-border bg-honey-tint" : ""}`
      }
    >
      {!compact && (
        <div className="flex flex-col">
          <span className="font-semibold">{text.title}</span>
          <span className="text-ink-2 text-sm">{text.line}</span>
        </div>
      )}
      {button}
      {state.error && !open && (
        <p role="alert" className="text-danger w-full text-sm">
          {state.error}
        </p>
      )}
      {open && (
        <Sheet labelledBy={titleId} onClose={() => setOpen(false)} closable={!pending}>
          <h2 id={titleId} className="section-title pr-10">
            {PAUSE_BOX_TITLE[now]}
          </h2>
          <ul className="mt-3 flex flex-col gap-2">
            {pauseChoices(now, place).map((c) => (
              <li key={c.key}>
                <form action={action}>
                  <input type="hidden" name="replies" value={String(c.replies)} />
                  <input type="hidden" name="automations" value={String(c.automations)} />
                  <button
                    type="submit"
                    disabled={pending}
                    className="border-line hover:bg-subtle flex min-h-14 w-full flex-col items-start justify-center rounded-xl border px-4 py-2.5 text-left transition-colors duration-150 disabled:opacity-60"
                  >
                    <span className="font-semibold">{c.label}</span>
                    <span className="text-ink-2 text-sm">{c.hint}</span>
                  </button>
                </form>
              </li>
            ))}
          </ul>
          {state.error && (
            <p role="alert" className="text-danger mt-3 text-sm">
              {state.error}
            </p>
          )}
        </Sheet>
      )}
    </div>
  );
}
