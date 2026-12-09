// What an owner needs before connecting each platform (7 Dec): the first trial customer tried
// Threads and LinkedIn twice and never finished (Threads signs in through a business Instagram).
// Said on the tile, and again with more words when a connect comes back wrong or never finishes.
// Pure and client-safe (no server imports): client components import this file directly.
// Source: Zernio docs, "Before you start" on each platform page, read 7 Dec 2026 (`docs` below).

import { PLATFORM_IDS, type PlatformId } from "./platforms";

export interface ConnectHint {
  /** One short line on the tile, under the platform's name. */
  needs: string;
  /** One or two sentences for the problem screen and "Didn't finish?". */
  detail: string;
  /** The docs page it comes from (for us, never shown). */
  docs: string;
}

const DOCS = "https://docs.zernio.com";

/**
 * Every platform has an entry: a hint, or null where Waggle doesn't connect it from these lists
 * (email, phone and texts connect elsewhere; X, Reddit and Snapchat aren't open) or the docs say
 * nothing an owner needs first.
 */
export const CONNECT_HINTS: Record<PlatformId, ConnectHint | null> = {
  instagram: {
    needs: "A business or creator account, not personal",
    detail:
      "Instagram connects only a business or creator account; a personal one can't. You don't need a Facebook Page.",
    docs: `${DOCS}/platforms/instagram`,
  },
  threads: {
    needs: "Signs in with a business or creator Instagram",
    detail:
      "Threads signs in through Instagram, so you need an Instagram business or creator account with Threads turned on. A personal Instagram won't work.",
    docs: `${DOCS}/platforms/threads`,
  },
  facebook: {
    needs: "A business Page you're an admin or editor of",
    detail:
      "Facebook connects a Page, not your personal profile. You need to be an admin or editor of that Page.",
    docs: `${DOCS}/platforms/facebook`,
  },
  linkedin: {
    needs: "A company page you're an admin of",
    detail:
      "Waggle answers comments on LinkedIn company pages only. After you sign in, pick a company page you're an admin of, not your personal profile.",
    docs: `${DOCS}/platforms/linkedin`,
  },
  tiktok: {
    needs: "DMs need a business account (not EU or UK)",
    detail:
      "Any TikTok account connects for comments. Answering DMs needs a TikTok business account registered outside the EU, Switzerland and the UK.",
    docs: `${DOCS}/platforms/tiktok/inbox`,
  },
  googlebusiness: {
    needs: "A verified business location",
    detail:
      "Google connects only a verified business location. After you sign in, pick the location you manage.",
    docs: `${DOCS}/platforms/google-business`,
  },
  youtube: {
    needs: "The Google account that owns your channel",
    detail:
      "Pick the Google account that owns your channel; if it's on a Brand Account, pick that one. Access given only inside YouTube Studio isn't enough.",
    docs: `${DOCS}/platforms/youtube`,
  },
  pinterest: {
    needs: "At least one board to pin to",
    detail: "Pins go to a board. Make one in Pinterest first; you pick it after you sign in.",
    docs: `${DOCS}/platforms/pinterest`,
  },
  whatsapp: {
    needs: "A WhatsApp Business number, not a personal one",
    detail:
      "WhatsApp connects a business account with a phone number, through Meta Business; a personal WhatsApp can't. No business account yet? Meta makes one while you connect.",
    docs: `${DOCS}/platforms/whatsapp`,
  },
  bluesky: {
    needs: "Your handle and an app password",
    detail:
      "Make an app password in Bluesky's settings, then type it here with your handle. It isn't your main password.",
    docs: `${DOCS}/platforms/bluesky`,
  },
  telegram: {
    needs: "Our bot as an admin that can post",
    detail:
      "Add our bot to your channel or group as an admin allowed to post messages, then send it the code. A bot that's only a member won't work.",
    docs: `${DOCS}/platforms/telegram`,
  },
  line: {
    needs: "A LINE Official Account",
    detail:
      "You need a LINE Official Account with Messaging API turned on, in LINE Official Account Manager under Settings.",
    docs: `${DOCS}/platforms/line`,
  },
  discord: {
    needs: "Adds our bot to your Discord server",
    detail: "Waggle posts through a bot you add to your server while you connect.",
    docs: `${DOCS}/platforms/discord`,
  },
  twitter: null,
  reddit: null,
  snapchat: null,
  imap: null,
  google: null,
  microsoft: null,
  phone: null,
  sms: null,
  rcs: null,
  imessage: null,
};

/** The hint for a stored platform id; null when there is none or the id is unknown. */
export function connectHint(platform: string): ConnectHint | null {
  return (PLATFORM_IDS as readonly string[]).includes(platform)
    ? CONNECT_HINTS[platform as PlatformId]
    : null;
}

/**
 * The app a phone may jump into during each platform's sign-in (Threads signs in through
 * Instagram). Seen in production (7 Dec, then 2-9 Dec on iPhones and Android), not in the docs.
 */
const SIGN_IN_APP: Readonly<Record<string, string>> = {
  instagram: "Instagram",
  threads: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
};

/**
 * Pure: on a phone (iPhone, iPad or Android), the tip for a platform whose sign-in can open its own
 * app and leave the owner there (board RPhoneConnectRescue, approved 9 Dec: every phone, Instagram,
 * Facebook and TikTok, each naming its own app). Computers: null.
 */
export function appSwitchTip(platform: string, phone: boolean): string | null {
  const app = SIGN_IN_APP[platform];
  return phone && app ? `Tip: if ${app} opens its own app, come back to this tab to finish.` : null;
}

/** Pure: an iPhone or iPad user agent (iPadOS reports as a Mac with touch, so only the name). */
export function isIosAgent(ua: string | null | undefined): boolean {
  return !!ua && /iPhone|iPad|iPod/.test(ua);
}

/**
 * Pure: a phone or tablet, the same way the in-app check tells them apart (auth's deviceOf: iPhone,
 * iPad, iPod or Android), plus any other agent that says "Mobi".
 */
export function isPhoneAgent(ua: string | null | undefined): boolean {
  return !!ua && /iPhone|iPad|iPod|Android|Mobi/i.test(ua);
}
