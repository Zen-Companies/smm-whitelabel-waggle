import { Check } from "lucide-react";
import { cn } from "cn";

// Walter's step bar (combined onboarding, approved 5 Dec): "1 Connect — 2 See what you found —
// 3 First win" on Connect, the read and what it found. Steps before the current one show a tick.
// 5a "Nothing to catch up on" names the third step "Answer them". Server-safe.

export function OnboardingSteps({
  current,
  third = "First win",
}: {
  current: 1 | 2 | 3;
  third?: string;
}) {
  const labels = ["Connect", "See what you found", third];
  return (
    <ol
      aria-label="Setup steps"
      className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[12.5px]"
    >
      {labels.map((label, i) => {
        const n = i + 1;
        const done = n < current;
        const on = n === current;
        return (
          <li key={label} className="flex items-center gap-2">
            {i > 0 && (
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
              {label}
              {done && <span className="sr-only"> (done)</span>}
            </span>
          </li>
        );
      })}
    </ol>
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
