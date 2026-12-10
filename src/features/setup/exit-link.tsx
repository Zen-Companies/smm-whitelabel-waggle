import type { ReactNode } from "react";
import type { OnboardingExit } from "@/lib/setup/onboarding";
import { leaveOnboarding } from "./exit-actions";

/**
 * A way out of onboarding (Finish later, Go to my home; owner, 10 Dec), drawn like the link it
 * replaces. A form, not a link: only these end onboarding, and a link's prefetch can't.
 */
export function ExitLink({
  how,
  to,
  className,
  children,
}: {
  how: OnboardingExit;
  /** The home it opens: /today, or /catch-up on Free. */
  to: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <form action={leaveOnboarding} className="contents">
      <input type="hidden" name="how" value={how} />
      <input type="hidden" name="to" value={to} />
      <button type="submit" className={`cursor-pointer ${className ?? ""}`}>
        {children}
      </button>
    </form>
  );
}
