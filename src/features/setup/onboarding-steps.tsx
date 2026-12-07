import { Check } from "lucide-react";
import { cn } from "cn";
import { LANE3_SECOND, LANE3_THIRD } from "./engagement-path";
import { stepBarLabel, stepItems, stepPhoneLine } from "./step-bar";

// Walter's step bar (combined onboarding, approved 5 Dec): "1 Connect — 2 See what you found —
// 3 First win" on Connect, the read and what it found. Steps before the current one show a tick.
// 5a "Nothing to catch up on" names the third step "Answer them". Server-safe.

export function OnboardingSteps({
  current,
  second = "See what you found",
  third = "First win",
}: {
  current: 1 | 2 | 3;
  /** Lane 3 (part 3): "Connect — What you found — First post". */
  second?: string;
  third?: string;
}) {
  const labels = ["Connect", second, third];
  // HIG pass (7 Dec, owner's pick): on a phone one line "Step 1 of 3 · Connect" with a thin bar
  // showing how far along; from sm: up the numbered steps with every label. The phone line is
  // full width wherever it sits (it shrank inside the scan's row, 7 Dec).
  return (
    <>
      <div className="flex w-full flex-col gap-2 sm:hidden" aria-hidden>
        <p className="text-ink-2 text-[13px] font-medium">{stepPhoneLine(labels, current)}</p>
        <span className="flex gap-1">
          {labels.map((l, i) => (
            <span
              key={l}
              className={cn(
                "h-1 flex-1 rounded-full",
                i + 1 < current ? "bg-ink" : i + 1 === current ? "bg-honey" : "bg-line-strong",
              )}
            />
          ))}
        </span>
      </div>
      <ol
        aria-label={stepBarLabel(labels, current)}
        className="sr-only flex-wrap items-center gap-x-2 gap-y-1.5 text-[12.5px] sm:not-sr-only sm:flex"
      >
        {stepItems(labels, current).map(({ n, label, state }) => {
          const done = state === "done";
          const on = state === "current";
          return (
            <li key={label} className="flex items-center gap-2">
              {n > 1 && (
                <span aria-hidden className="text-line-strong">
                  —
                </span>
              )}
              <span
                aria-current={on ? "step" : undefined}
                className={cn(
                  "flex items-center gap-1.5",
                  on ? "text-ink font-semibold" : "text-ink-3",
                )}
              >
                <span
                  className={cn(
                    "inline-flex size-5 items-center justify-center rounded-full text-[11px] font-bold",
                    done
                      ? "bg-ink text-surface"
                      : on
                        ? "bg-honey text-[#17140F]"
                        : "border-line-strong border",
                  )}
                >
                  {done ? <Check className="size-3" strokeWidth={2.6} aria-hidden /> : n}
                </span>
                <span>{label}</span>
                {done && <span className="sr-only"> (done)</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/**
 * The green trust band (Walter's Connect, Pick your Page and 3b): a lock and one line. Sits above
 * the bottom of the screen.
 */
export function TrustBand({ children }: { children: React.ReactNode }) {
  return (
    <p className="border-success/25 bg-success-soft text-success flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[13px] leading-snug">
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className="mt-0.5 size-4 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      >
        <rect x="3" y="7" width="10" height="7" rx="1.5" />
        <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
      </svg>
      <span>{children}</span>
    </p>
  );
}

/** Walter's progress dots on lane 3 ("2 of 4"): one per screen, the current one wide in honey. */
export function ProgressDots({ at, of }: { at: number; of: number }) {
  return (
    <span className="inline-flex items-center gap-1.5" role="img" aria-label={`${at} of ${of}`}>
      {Array.from({ length: of }, (_, i) => (
        <span
          key={i}
          aria-hidden
          className={cn(
            "h-1.5 rounded-full",
            i + 1 === at ? "bg-honey w-5" : i + 1 < at ? "bg-ink w-1.5" : "bg-line-strong w-1.5",
          )}
        />
      ))}
    </span>
  );
}

const CONFETTI_COLORS = ["#F5B700", "#C98A00", "#17140F", "#2E7D4F", "#FFD36B"];

/** Q4's confetti: a short fall, once (CSS .q4-confetti; none with reduced motion). */
export function Confetti() {
  return (
    <span aria-hidden className="q4-confetti">
      {Array.from({ length: 28 }, (_, i) => (
        <i
          key={i}
          style={
            {
              left: `${(i * 37) % 100}%`,
              background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
              animationDelay: `${(i % 7) * 70}ms`,
              "--dx": `${((i * 53) % 80) - 40}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </span>
  );
}

/** Lane 3's top (part 3): the step bar (Connect — What you found — First post) and the dots. */
export function Lane3Top({ at }: { at: number }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <OnboardingSteps current={3} second={LANE3_SECOND} third={LANE3_THIRD} />
      <ProgressDots at={at} of={4} />
    </div>
  );
}
