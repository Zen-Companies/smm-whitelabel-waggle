// "Waggle in 10 seconds" (board "Card-first onboarding", approved 30 Nov): the 4-frame example
// shown before the card. EXAMPLE ONLY: every word and number here is pre-written for the demo (one
// neutral salon for everyone, decided 30 Nov). No AI, no account, no customer, nothing real. Pure,
// tested.

export const DEMO_EXAMPLE = {
  /** Frame 1 (0–3 s): customer DMs arrive. */
  incoming: ["Hi! Do you take walk-ins today?", "How much is a cut?"],
  /** Frame 2 (3–6 s): Waggle's reply types itself. */
  reply: "Yes! We're open till 6, come by anytime 💇",
  replyNote: "In your words, from your answers. Never makes up prices.",
  /** Frame 3 (6–8 s): Send, Sent, the customer answers. */
  sentTo: "Sent to @maya · 2 sec",
  customerBack: "Great, see you at 3!",
  /** Frame 4 (8–10 s): a week, handled. Example numbers, not anyone's real week. */
  week: [
    { value: "148", label: "messages in" },
    { value: "131", label: "answered" },
    { value: "4h", label: "saved" },
    { value: "0", label: "missed DMs" },
  ],
  weekNote: "Plus posts scheduled for you, and a Monday summary.",
} as const;

export const DEMO_FRAMES = [
  { title: "This is what Waggle does for you", caption: "A customer messages you", endsAt: 3000 },
  { title: "Waggle writes the reply", caption: "Waggle writes the reply", endsAt: 6000 },
  {
    title: "You tap Send, or let it reply on its own",
    caption: "You approve, it sends",
    endsAt: 8000,
  },
  { title: "Every week, handled", caption: "Your week, handled", endsAt: 10000 },
] as const;

/** One play: about 10 seconds. */
export const DEMO_MS = 10_000;
/** After a play the last frame rests this long, then the demo plays again, softly. */
export const DEMO_REST_MS = 5_000;

export interface DemoState {
  /** 0–3. */
  frame: 0 | 1 | 2 | 3;
  /** Frame 1: how many incoming messages show (1–2). */
  incoming: number;
  /** Frame 2: how much of the reply is typed, 0–1. */
  typed: number;
  /** Frame 3: "send" (the button), "sent", then "answered" (the customer wrote back). */
  send: "send" | "sent" | "answered";
  /** Frame 4: the tiles show. */
  week: boolean;
}

/** Pure: what shows `ms` into the demo (it loops: a 10 s play, then the last frame rests). */
export function demoAt(ms: number): DemoState {
  const t = Math.max(0, ms) % (DEMO_MS + DEMO_REST_MS);
  const frame = (t < 3000 ? 0 : t < 6000 ? 1 : t < 8000 ? 2 : 3) as DemoState["frame"];
  return {
    frame,
    incoming: frame === 0 ? (t < 1200 ? 1 : 2) : 2,
    // The reply types over 1.8 s from 3.3 s, then stays whole.
    typed: frame === 0 ? 0 : frame === 1 ? Math.min(1, Math.max(0, (t - 3300) / 1800)) : 1,
    send: frame < 2 ? "send" : t < 6700 ? "send" : t < 7300 ? "sent" : "answered",
    week: frame === 3,
  };
}

/** Pure: the reply as typed so far (whole characters, emoji kept whole). */
export function typedText(text: string, fraction: number): string {
  const chars = Array.from(text);
  return chars.slice(0, Math.round(chars.length * Math.min(1, Math.max(0, fraction)))).join("");
}
