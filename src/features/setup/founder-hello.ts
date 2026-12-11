// A hello from Jason, the founder (owner, 11 Dec): right after sign-up, and back from Start my free
// month, a short video of Jason sits at the top of Connect. It never blocks connecting: most owners
// connect within a minute or two, so the video is a tap away, not a screen to get through. ✕ hides
// it for good, and so does watching it to the end. Remembered in a cookie (this browser only): it's
// the owner's view, not a setting, so no table and no audit row (as the AI card, 10 Dec).

/**
 * The video (vertical, 30 s, Jason's own voice), its first frame and its captions. Remade 11 Dec
 * from the cap-and-hoodie photo with the owner's new script (HeyGen Avatar 6 Pro, ElevenLabs voice),
 * ending on the Waggle bee sting from the ads, with the ad chime as the loop closes.
 */
export const FOUNDER_HELLO = {
  src: "https://vkwstnnrqxcbiafyjkfc.supabase.co/storage/v1/object/public/welcome-videos/welcome-c-kula-ding.mp4",
  poster: "/welcome/jason-hello-cap.jpg",
  captions: "/welcome/jason-hello-cap.en.vtt",
  length: "0:30",
} as const;

/** The cookie that hides the hello once it's closed or watched. */
export const FOUNDER_HELLO_COOKIE = "waggle_founder_hello_hidden";

/** How long the hello stays hidden: a year, in effect for good. */
export const FOUNDER_HELLO_HIDE_SECONDS = 365 * 24 * 60 * 60;

/** How long "Video hidden. Undo" stays in the card's place. */
export const FOUNDER_HELLO_UNDO_MS = 6_000;

/** document.cookie strings to hide the hello, and to show it again (Undo). */
export function founderHelloCookieStrings(): { hide: string; show: string } {
  const name = FOUNDER_HELLO_COOKIE;
  return {
    hide: `${name}=1; path=/; max-age=${FOUNDER_HELLO_HIDE_SECONDS}; samesite=lax`,
    show: `${name}=; path=/; max-age=0; samesite=lax`,
  };
}

/**
 * Whether Connect shows the hello: to an Owner only (not someone who came to join a team), not on
 * the team-invites screen, and not once it's been hidden or watched on this browser.
 */
export function showsFounderHello({
  role,
  invitesFirst,
  hidden,
}: {
  role: string;
  invitesFirst: boolean;
  hidden: boolean;
}): boolean {
  return role === "owner" && !invitesFirst && !hidden;
}
