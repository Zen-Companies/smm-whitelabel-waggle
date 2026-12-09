import type { AutonomyMode, Category } from "./policy";

/**
 * The categories with the full choice (Off / Ask me first / Auto-reply). policy() never answers
 * spam (§11 step 2).
 */
export const CONFIGURABLE_CATEGORIES = ["faq", "lead"] as const satisfies Category[];
export type ConfigurableCategory = (typeof CONFIGURABLE_CATEGORIES)[number];

/**
 * Drafts for unclear messages and complaints (approved 2 Dec): Off or Ask me first only. They
 * never go out on their own; policy() treats a stray "auto" as "approve".
 */
export const ASK_ONLY_CATEGORIES = ["unclear", "complaint"] as const satisfies Category[];
export type AskOnlyCategory = (typeof ASK_ONLY_CATEGORIES)[number];

/** Every category the owner can set, in the order the settings show them. */
export const SETTABLE_CATEGORIES = [
  ...CONFIGURABLE_CATEGORIES,
  ...ASK_ONLY_CATEGORIES,
] as const satisfies Category[];
export type SettableCategory = (typeof SETTABLE_CATEGORIES)[number];

export const AUTONOMY_MODES = ["off", "approve", "auto"] as const satisfies AutonomyMode[];
export const ASK_ONLY_MODES = ["off", "approve"] as const satisfies AutonomyMode[];

const isAskOnly = (category: string): category is AskOnlyCategory =>
  (ASK_ONLY_CATEGORIES as readonly string[]).includes(category);

/** The modes the owner can choose for a category: never Auto-reply for the ask-only ones. */
export function modesFor(category: SettableCategory): readonly AutonomyMode[] {
  return isAskOnly(category) ? ASK_ONLY_MODES : AUTONOMY_MODES;
}

/** Pure: whether a category may be set to a mode (updateAutonomyMode's check). */
export function modeAllowed(category: SettableCategory, mode: AutonomyMode): boolean {
  return modesFor(category).includes(mode);
}

export const CATEGORY_LABELS: Record<Category, string> = {
  faq: "Questions",
  lead: "Leads",
  complaint: "Complaints",
  unclear: "Unclear messages",
  spam: "Spam",
};

/** Segmented control labels (docs/design.md §3). */
export const MODE_LABELS: Record<AutonomyMode, string> = {
  off: "Off",
  approve: "Ask me first",
  auto: "Auto-reply",
};

export const MODE_DESCRIPTIONS: Record<AutonomyMode, string> = {
  off: "No suggested reply: these come straight to you.",
  approve: "A reply is drafted from your business info and waits for your OK.",
  auto: "Replies go out on their own when your business info covers the question.",
};

/** What "Ask me first" means for unclear messages and complaints (2 Dec). */
export const ASK_ONLY_DESCRIPTIONS: Record<AskOnlyCategory, Record<"off" | "approve", string>> = {
  unclear: {
    off: "No suggested reply: these come straight to you.",
    approve: "Waggle suggests one short question to find out what they need. It waits for your OK.",
  },
  complaint: {
    off: "No suggested reply: these come straight to you.",
    approve:
      "Waggle suggests a short apology, and asks them to message privately when it's a comment. It waits for your OK.",
  },
};

/** Pure: the sentence under a category's switch for the chosen mode. */
export function modeDescription(category: SettableCategory, mode: AutonomyMode): string {
  if (isAskOnly(category))
    return ASK_ONLY_DESCRIPTIONS[category][mode === "off" ? "off" : "approve"];
  return MODE_DESCRIPTIONS[mode];
}

/** What always happens to the categories the owner can't change ("Always you", design v2). */
export const FIXED_BEHAVIOUR: Record<Exclude<Category, SettableCategory>, string> = {
  spam: "Hidden",
};

/** One plain sentence per kind of message, so the choice is understood before it's made. */
export const CATEGORY_HINTS: Record<Category, string> = {
  faq: "Hours, prices, menu, parking.",
  lead: "Bookings, orders and quote requests. Details are saved to Leads and emailed to you either way.",
  complaint: "Upset customers. Never sent on its own: you always check these first.",
  unclear: "When Waggle can't tell what someone wants. Never sent on its own.",
  spam: "Sales pitches and scams. Spam DMs are left alone; spam comments come to you to hide, or are hidden for you below.",
};
