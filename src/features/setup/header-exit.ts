// The setup header's way out (owner, 7 Dec; Walter's mockup): "waggle." on the left, "Need help?"
// and one way out on the right. Finish later goes to /today and the app's gates route from there.
// On Connect nothing is connected yet (a connected business is sent on to setup), so /today would
// bounce straight back here: a small "Sign out" instead. On /setup the frame has its own Finish
// later (held during "Sending… Undo", off for Free), so the header shows none, one per screen.

export type HeaderExit = "finish-later" | "sign-out" | "none";

export function headerExit(path: string): HeaderExit {
  const p = (path.split("?")[0] ?? "").replace(/\/$/, "") || "/";
  if (p === "/connect") return "sign-out";
  if (p === "/setup") return "none";
  // Onboarding P5 (11 Dec): the plan screens and the checkout have their own way out ("Not now,
  // stay on Free", or Not now on the exit plan screen, where onboarding has ended already).
  if (p === "/connect-more" || p === "/checkout") return "none";
  return "finish-later";
}

/** The organization switcher only when there's another organization to switch to. */
export const showsOrgSwitcher = (orgCount: number): boolean => orgCount >= 2;
