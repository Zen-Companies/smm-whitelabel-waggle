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

const keyOf = (line: string) => line.split(":")[0].trim().toLowerCase();

/**
 * Pure: offer lines the owner confirmed, merged into the list in business info (staging QA, 10
 * Dec). An item already listed takes the confirmed line when it has a price (a corrected price
 * replaces the old one); a new item is added at the end. Whole lines only: the owner's lines are
 * never cut, and a new line that doesn't fit under `max` (business info's limit) is left out.
 */
export function mergeLines(existing: string, lines: readonly string[], max = 4000): string {
  const out = existing.split("\n").filter((l) => l.trim());
  const fits = (next: string[]) => next.join("\n").length <= max;
  for (const line of lines) {
    const key = keyOf(line);
    if (!key) continue;
    const at = out.findIndex((l) => keyOf(l) === key);
    if (at >= 0) {
      if (!line.includes(":") || out[at].trim() === line.trim()) continue;
      const next = out.map((l, n) => (n === at ? line : l));
      if (fits(next)) out.splice(0, out.length, ...next);
      continue;
    }
    if (fits([...out, line])) out.push(line);
  }
  return out.join("\n");
}
