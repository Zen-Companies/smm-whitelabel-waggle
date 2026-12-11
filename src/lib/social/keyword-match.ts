// How a comment automation's words match a comment, as Waggle explains it (decision 8, 10 Dec):
// "word" is a whole word in any letter case ("BOOK", "book!", "I want to book" match; "booking",
// "bookshelf" don't). Used by the mock provider's dry run and by the chat's Try a comment while a
// live automation has unsaved changes. Zernio's own dry run stays the source of truth. Pure.

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Pure: the first keyword the comment matches, "" when it has no keywords (every comment), else null. */
export function matchedKeyword(
  text: string,
  keywords: readonly string[],
  matchMode: "exact" | "contains" | "word",
): string | null {
  const words = keywords.map((k) => k.trim()).filter(Boolean);
  if (!words.length) return "";
  const comment = text.trim().toLowerCase();
  for (const k of words) {
    const key = k.toLowerCase();
    if (
      matchMode === "exact"
        ? comment === key
        : matchMode === "contains"
          ? comment.includes(key)
          : new RegExp(`(?<![\\p{L}\\p{N}])${escape(key)}(?![\\p{L}\\p{N}])`, "iu").test(comment)
    ) {
      return k;
    }
  }
  return null;
}
