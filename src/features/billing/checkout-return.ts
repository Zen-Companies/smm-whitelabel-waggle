// Pure: where Stripe sends someone who backs out of Checkout without a word (the site's plan
// card, 25 Nov). After sign-up with a plan, backing out of Checkout lands in setup on Free with no
// error and no pop-up: the page the checkout started from, without the pop-up's parameters.

const DROP = ["upgrade", "welcome", "checkout", "session_id", "start"];

/** The plan page's ?from= when it opens from setup's "Your next 3 posts are ready". */
export const NEXT_POSTS_FROM = "next-posts";

/**
 * Pure: the plan picker's Checkout ends (board "The Free flow, screen by screen", screens 9-10,
 * approved 2 Dec). Cancel or a refused card: back to the picker with "No card was added". Paid
 * with a platform picked: the success pop-up over the Inbox carries on to connecting it (the
 * accounts version); without one, Your plan's own success (null: the caller's default).
 */
export function pickerReturns(
  connect: unknown,
  from: unknown = null,
): { returnTo: string | null; cancelPath: string } {
  // From setup's 3 saved posts (quiet accounts, 4 Dec): paying lands on "You're on Solo" with the
  // posts scheduled; backing out goes back to the posts' plan page.
  if (from === NEXT_POSTS_FROM) {
    return {
      returnTo: "/setup/scheduled?",
      cancelPath: `/connect-more?from=${NEXT_POSTS_FROM}&checkout=cancelled`,
    };
  }
  const platform = typeof connect === "string" && /^[a-z]{2,30}$/.test(connect) ? connect : null;
  return {
    returnTo: platform ? `/inbox?upgrade=accounts&platform=${platform}&` : null,
    cancelPath: platform
      ? `/connect-more?connect=${platform}&checkout=cancelled`
      : "/connect-more?checkout=cancelled",
  };
}

/** A path on this site, without the pop-up's and the link's parameters; null for anything else. */
export function quietCancelPath(back: unknown): string | null {
  if (typeof back !== "string" || !/^\/(?![/\\])[^\s]{0,400}$/.test(back)) return null;
  const url = new URL(back, "http://waggle.local");
  if (url.origin !== "http://waggle.local") return null;
  for (const k of DROP) url.searchParams.delete(k);
  const q = url.searchParams.toString();
  return q ? `${url.pathname}?${q}` : url.pathname;
}

/**
 * Onboarding P9, the Back rule's exception 1 (owner, 11 Dec): after paying, Back never reopens
 * the payment. Pure: where onboarding's checkout sends an organization whose plan is already
 * live: the screen before the plan offer it came from (the answer screen on the DMs path, the
 * next posts on the engagement path, Today after a way out), or the page the checkout was opened
 * from when that isn't a plan page (the first post's "+ Add").
 */
export function paidCheckoutBack(cancelPath: string): string {
  const url = new URL(cancelPath, "http://waggle.local");
  if (url.pathname !== "/connect-more") return quietCancelPath(cancelPath) ?? "/today";
  const from = url.searchParams.get("from");
  if (from === "dms") return url.searchParams.get("back") === "setup" ? "/setup" : "/setup/answer";
  if (from === NEXT_POSTS_FROM) return "/setup/next-posts";
  return "/today";
}
