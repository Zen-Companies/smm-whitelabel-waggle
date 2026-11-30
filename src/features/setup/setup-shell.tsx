import type { ReactNode } from "react";
import { SetupCombs } from "./combs";
import { SetupStepper } from "./setup-frame";
import { FinishLater, WayOutProvider } from "./way-out";

// The page frame of a setup screen. Kept apart from setup-frame.tsx, whose parts client screens
// import.

export function SetupFrame({
  step,
  done,
  children,
  wayOut = true,
  combs = null,
  note = null,
}: {
  step: 1 | 2 | 3;
  done: readonly boolean[];
  children: ReactNode;
  /** Finish later on the steps' row. */
  wayOut?: boolean;
  /** Card-first (30 Nov): the honeycomb's filled cells on top (null: none, as on Free). */
  combs?: number | null;
  /** Card-first: "Waggle has drafted N replies · ~M min saved" under the steps. */
  note?: string | null;
}) {
  // 21 Nov (board "Step 2 unfolds"): no second line under the steps ("What you missed · 1 of 2",
  // Need help?): the steps and the open part say where you are; help is the Feedback button.
  return (
    <main className="mx-auto flex min-h-[calc(100dvh-57px)] w-full max-w-[640px] flex-col px-4 pt-5 pb-16 md:pt-8 md:pb-20">
      <WayOutProvider>
        {combs !== null && (
          <div className="mb-3">
            <SetupCombs on={combs} />
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <SetupStepper current={step} done={done} />
          {wayOut && <FinishLater />}
        </div>
        {note && (
          <p className="border-success/25 bg-success-soft text-success mt-3 mb-0 rounded-xl border px-3 py-2 text-[13px] font-semibold">
            {note}
          </p>
        )}
        <div className="mt-4 flex flex-1 flex-col gap-3.5">{children}</div>
      </WayOutProvider>
    </main>
  );
}
