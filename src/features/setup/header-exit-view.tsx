"use client";

import { usePathname } from "next/navigation";
import { ExitLink } from "./exit-link";
import { headerExit } from "./header-exit";

/**
 * The setup header's one way out, for the page shown now (onboarding audit, 10 Dec): the layout
 * stays put between setup's pages, so read from the request it showed the first page's way out
 * (no Finish later on /setup/first-post after /setup, Sign out after Connect).
 */
export function HeaderExitView({
  className,
  signOut,
}: {
  className: string;
  signOut: () => Promise<void>;
}) {
  const exit = headerExit(usePathname() ?? "");
  if (exit === "finish-later") {
    return (
      <ExitLink how="finish_later" to="/today" className={className}>
        Finish later
      </ExitLink>
    );
  }
  if (exit === "sign-out") {
    return (
      <form action={signOut}>
        <button type="submit" className={className}>
          Sign out
        </button>
      </form>
    );
  }
  return null;
}
