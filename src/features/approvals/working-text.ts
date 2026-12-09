/** Pure: what Waggle is doing with a message it hasn't finished (4 Dec), or null if it's done. */
export function workingText(status: string): string | null {
  if (status === "new") return "Waggle is reading this message…";
  if (status === "classified") return "Waggle is writing a reply…";
  if (status === "drafted") return "Waggle is checking the reply…";
  return null;
}
