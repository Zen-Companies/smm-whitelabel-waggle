import { formatHours, weekOf, type OpenDay } from "./chat-hours";

// When Waggle needs a fact to answer a message in the catch-up chat (board "The Free flow, screen
// by screen", 6, approved 2 Dec), the right editor shows in the chat, as in setup step 3: the
// week card for hours, the address card for where, contact for a number or email, item + price
// rows for prices, Yes / No for a yes-or-no question, else a typing box. Pure: from the
// customer's words only (no AI), so it's instant and never wrong in a costly way: the typing box
// is always one tap away.

export type AnswerEditor = "hours" | "address" | "contact" | "price" | "yesno" | "text";

const HOURS =
  /\b(open|opens|opening|close|closes|closing|hours?|what time|today|tomorrow|tonight|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday|holiday)\b/i;
const ADDRESS =
  /\b(where|address|location|located|directions?|map|branch|near|parking|how (do|can) i get)\b/i;
const CONTACT = /\b(phone|number|call|contact|email|e-mail|whats ?app|viber)\b/i;
const PRICE = /(\bhow much\b|\bprice|\bcost|\brate|\bfee|\bquote|\bmagkano\b|[$₱€£]\s?\d)/i;
const YES_NO =
  /^\s*(do|does|did|are|is|can|could|will|would|have|has|may)\b|\b(do you (have|accept|take|offer|deliver|ship|do))\b|\b(is (it|there|this|that))\b|\bstill available\b/i;

/** Pure: which editor helps the owner answer this message. */
export function editorFor(text: string): AnswerEditor {
  const t = text.trim();
  if (!t) return "text";
  if (PRICE.test(t)) return "price";
  if (HOURS.test(t)) return "hours";
  if (ADDRESS.test(t)) return "address";
  if (CONTACT.test(t)) return "contact";
  if (YES_NO.test(t)) return "yesno";
  return "text";
}

/**
 * Pure: the chat's ending words (Febron, 2 Dec): "All caught up" only when nothing was skipped
 * (a skipped message is still waiting); none sent: "Done for now", the balloon still pops.
 */
export function endingWords(
  sent: number,
  skipped: number,
): { bee: string; head: string; sub: string; celebrate: boolean } {
  const replies = (n: number) => (n === 1 ? "1 reply is" : `${n} replies are`);
  const still = skipped === 1 ? "the 1 you skipped is" : `the ${skipped} you skipped are`;
  if (sent === 0) {
    return {
      bee:
        skipped > 0
          ? `That’s everyone for now. ${still.charAt(0).toUpperCase()}${still.slice(1)} still waiting.`
          : "That’s everyone for now.",
      head: "Done for now",
      sub: skipped > 0 ? `${skipped} skipped for later` : "",
      celebrate: true,
    };
  }
  if (skipped === 0) {
    return {
      bee: `That’s everyone. ${replies(sent)} on the way. Nice work!`,
      head: "All caught up!",
      sub: `${sent} ${sent === 1 ? "reply" : "replies"} sent`,
      celebrate: true,
    };
  }
  return {
    bee: `That’s everyone for now. ${replies(sent)} on the way, and ${still} still waiting.`,
    head: "Nice work!",
    sub: `${sent} sent · ${skipped} skipped for later`,
    celebrate: true,
  };
}

/** What Waggle says before its editor. */
export const EDITOR_ASK: Record<AnswerEditor, string> = {
  hours: "I don’t have your hours yet. Set them once:",
  address: "I don’t have your address yet. Where can customers find you?",
  contact: "I don’t have your contact details yet:",
  price: "I don’t have this price yet. What do you charge?",
  yesno: "I don’t know that yet. Do you?",
  text: "I don’t know how to answer this yet. Tell me like you’d tell a new staff member:",
};

/** Pure: the business-info line an editor saves (then Waggle writes the reply from it). */
export function factsFrom(
  editor: AnswerEditor,
  value:
    | { days: OpenDay[] }
    | { text: string }
    | { yes: boolean; detail?: string }
    | { rows: { item: string; price: string }[] },
): string {
  if ("days" in value) return `Opening hours: ${formatHours(weekOf(value.days))}`;
  if ("yes" in value) {
    const detail = value.detail?.trim();
    return `${value.yes ? "Yes" : "No"}${detail ? `. ${detail}` : "."}`;
  }
  if ("rows" in value) {
    const rows = value.rows
      .map((r) => ({ item: r.item.trim(), price: r.price.trim() }))
      .filter((r) => r.item && r.price);
    return `Prices: ${rows.map((r) => `${r.item}: ${r.price}`).join("; ")}`;
  }
  const text = value.text.trim();
  if (editor === "address") return `Address: ${text}`;
  if (editor === "contact") return `Contact: ${text}`;
  return text;
}
