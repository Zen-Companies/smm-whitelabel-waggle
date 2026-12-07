import type { ReactNode } from "react";
import { cn } from "cn";
import { SetupCombs } from "./combs";
import { FinishLater, WayOutProvider } from "./way-out";

// The page frame of a setup screen. Kept apart from setup-frame.tsx, whose parts client screens
// import.

export function SetupFrame({
  children,
  wayOut = true,
  combs = null,
  note = null,
  wide = false,
  back = null,
}: {
  /** In the app (onboarding done, hotfix 8 Dec): "← Today" on top instead of the honeycomb. */
  back?: ReactNode;
  /** Free's results in catch-up's three columns on a computer (approved 2 Dec). */
  wide?: boolean;
  /** Which step it is (kept for callers; no stepper is drawn since the agreed Dec 1 flow). */
  step: 1 | 2 | 3;
  done: readonly boolean[];
  children: ReactNode;
  /** Finish later (into the app). Free has no dashboard (approved 2 Dec): off for Free. */
  wayOut?: boolean;
  /** Card-first (30 Nov): the honeycomb's filled cells on top (null: none, as on Free). */
  combs?: number | null;
  /** Card-first: "Waggle has drafted N replies · ~M min saved" under the steps. */
  note?: string | null;
}) {
  // Plain pages (board "The Free flow, screen by screen", approved 2 Dec): no stepper.
  return (
    <main
      className={cn(
        "mx-auto flex min-h-[calc(100dvh-57px)] w-full flex-col px-4 pt-5 pb-16 md:pt-8 md:pb-20",
        wide ? "max-w-[1080px] md:px-8" : "max-w-[640px]",
      )}
    >
      <WayOutProvider>
        {back && <div className="mb-1">{back}</div>}
        {combs !== null && (
          <div className="mb-3">
            <SetupCombs on={combs} />
          </div>
        )}
        {wayOut && (
          <div className="flex justify-end">
            <FinishLater />
          </div>
        )}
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
