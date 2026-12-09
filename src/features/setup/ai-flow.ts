import { BUSINESS_KINDS } from "./starter";

// Set up with your AI (board approved 30 Nov) inside setup: right after connecting, "Now teach
// Waggle your answers. How?" (Set up with your AI, or Answer a few questions = step 2 and 3 as
// today). The AI way: connect your AI → it fills in live → review → on to what you missed. Pure,
// tested.

export const AI_SCREENS = ["teach", "ai", "ai-review", "ai-paste"] as const;
export type AiScreen = (typeof AI_SCREENS)[number];

export const isAiScreen = (v: unknown): v is AiScreen =>
  typeof v === "string" && (AI_SCREENS as readonly string[]).includes(v);

export type TeachWay = "ai" | "questions";
export const isTeachWay = (v: unknown): v is TeachWay => v === "ai" || v === "questions";

/**
 * Which AI screen opens, or null for setup's usual screens. A link to one opens it (Connect your
 * AI and the review also after setup: Teach Waggle, Business info's "Set up with your AI", and what
 * an AI adds later; the choice only before the end). Without one, and only when setup opens them
 * by itself (`auto`; not on Walter's combined onboarding, QUIET_PATH_ENABLED, whose order stays):
 * the choice while no way was chosen (unless the owner is already in step 3's conversation), the AI
 * screen while the AI way isn't reviewed yet.
 */
export function aiScreenToOpen(i: {
  requested: string | null;
  teachWay: TeachWay | null;
  reviewed: boolean;
  finished: boolean;
  savedScreen: unknown;
  /** False with QUIET_PATH_ENABLED: only a link opens an AI screen. */
  auto: boolean;
}): AiScreen | null {
  if (isAiScreen(i.requested)) {
    if (i.finished && i.requested === "teach") return "ai-review";
    return i.requested;
  }
  if (i.requested) return null;
  if (i.finished || !i.auto) return null;
  if (i.teachWay === null) return i.savedScreen === "chat" ? null : "teach";
  if (i.teachWay === "ai" && !i.reviewed) return "ai";
  return null;
}

const KIND_WORDS: [RegExp, string][] = [
  [
    /caf[eé]|coffee|restaurant|bakery|bistro|bar\b|pub\b|diner|food|kitchen|pizz|catering|eatery|tea\b|brunch|deli\b|grill|takeaway/i,
    "food",
  ],
  [/salon|spa\b|barber|nail|beauty|hair|lash|brow|massage|wax|makeup|aesthetic/i, "beauty"],
  [/real estate|realtor|realty|property|properties|estate agent/i, "realestate"],
  [/gym|fitness|yoga|pilates|studio|crossfit|martial|dance|personal train|boxing|swim/i, "fitness"],
  [
    /clinic|dental|dentist|physio|chiro|vet\b|veterinar|optom|doctor|medical|therap|health/i,
    "health",
  ],
  [/shop|store|boutique|retail|florist|gift|clothing|fashion|jewel|book ?shop|market/i, "shop"],
  [
    /plumb|electric|clean|repair|garden|landscap|builder|construct|mechanic|photograph|tutor|consult|account|lawyer|agency|service|handyman|pest|movers|removal|painter|roof/i,
    "services",
  ],
];

/** Pure: the business kind for what the AI said ("café" → food), else Something else + words. */
export function kindForType(type: string): { kind: string; words: string } {
  const t = type.trim();
  const label = BUSINESS_KINDS.find((k) => k.label.toLowerCase() === t.toLowerCase());
  if (label) return { kind: label.key, words: "" };
  const hit = KIND_WORDS.find(([re]) => re.test(t));
  return hit ? { kind: hit[1], words: "" } : { kind: "other", words: t };
}
