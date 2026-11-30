// EXAMPLE ONLY (board "Quick tour in the Inbox before the card", approved 1 Dec). The four generic
// conversations the example Inbox shows before the card. They live in the browser only: imported
// by the tour's client view and nothing else (inbox-tour.test.ts checks it), never saved, never
// sent, never mixed with real messages. Neutral names and questions that fit any business.

export type ExampleId = "sam" | "alex" | "jordan" | "riley";

export interface ExampleConversation {
  id: ExampleId;
  name: string;
  /** The platform's key, for its logo on the avatar. */
  platform: "instagram" | "facebook" | "googlebusiness";
  platformName: string;
  kind: "dm" | "comment" | "review";
  /** What the customer wrote. */
  text: string;
  /** "9:41": shown as is (no clock, no dates: it's an example). */
  at: string;
  /** Waggle's ready reply (Sam), or null when Waggle needs the owner (Alex) or nothing yet. */
  reply: string | null;
}

export const EXAMPLE_CONVERSATIONS: readonly ExampleConversation[] = [
  {
    id: "sam",
    name: "Sam",
    platform: "instagram",
    platformName: "Instagram",
    kind: "dm",
    text: "Hi! Are you open today?",
    at: "9:41",
    reply: "Hi! Yes, we're open until 6 today. See you soon 😊",
  },
  {
    id: "alex",
    name: "Alex",
    platform: "facebook",
    platformName: "Facebook",
    kind: "dm",
    text: "How much does it cost?",
    at: "9:32",
    reply: null,
  },
  {
    id: "jordan",
    name: "Jordan",
    platform: "googlebusiness",
    platformName: "Google",
    kind: "review",
    text: "5 stars: great service!",
    at: "9:10",
    reply: null,
  },
  {
    id: "riley",
    name: "Riley",
    platform: "facebook",
    platformName: "Facebook",
    kind: "comment",
    text: "Is this still available?",
    at: "8:55",
    reply: null,
  },
];

/** Sam's answer after the owner taps Send. */
export const EXAMPLE_THANKS = "Perfect, thank you!";

/** The example answer Add to answers saves (filled in: no typing in the tour). */
export const EXAMPLE_ANSWER = "Prices start at $25. Message us for a quote.";
