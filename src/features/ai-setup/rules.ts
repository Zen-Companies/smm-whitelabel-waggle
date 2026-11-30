// Set up with your AI: small pure rules shared by the store. Tested.

export type SetupRow = {
  teach_way: string | null;
  setup_done_at: string | null;
  ai_setup_reviewed_at: string | null;
};

/**
 * Pure: answers the AI adds go to "to check" while the brand's AI setup is open: the owner chose
 * "Set up with your AI" (or the AI started it with save_business_info / save_voice during setup)
 * and hasn't reviewed it yet. Otherwise add_answer saves straight to business info, as before.
 */
export function aiSetupIsOpen(t: SetupRow | null): boolean {
  return !!t && t.teach_way === "ai" && !t.ai_setup_reviewed_at;
}

/** Pure: new offer lines added under an existing list, without repeating an item. */
export function mergeLines(existing: string, lines: readonly string[], max = 2000): string {
  const have = existing
    .split("\n")
    .map((l) => l.split(":")[0].trim().toLowerCase())
    .filter(Boolean);
  const add = lines.filter((l) => !have.includes(l.split(":")[0].trim().toLowerCase()));
  return [existing.trim(), ...add].filter(Boolean).join("\n").slice(0, max);
}
