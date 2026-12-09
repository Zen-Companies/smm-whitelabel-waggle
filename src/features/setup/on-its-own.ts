import { asksFor, type OneAnswerKind } from "@/features/automations/suggestions";
import { setupTopic } from "./topics";

// Automations round 2 (approved 9 Dec): what the read's messages say for "Waggle can do these on
// its own": how many people asked for the type's one answer (round 3: the menu, to book, where to
// buy, listings, a quote or more info), and how many asked about prices in a comment and on how
// many posts. Counted by person (one sender asking twice counts once). Pure, tested.

export interface ReadMessage {
  text: string;
  kind: string;
  category: string | null;
  /** The post a comment is on (null for a DM). */
  postId: string | null;
  /** Who sent it (sender key, else the handle, else the row id). */
  sender: string;
}

export function readAsks(
  messages: ReadMessage[],
  kind: OneAnswerKind,
): {
  asks: number;
  priceAsks: number;
  pricePosts: number;
} {
  const asked = new Set<string>();
  const price = new Set<string>();
  const posts = new Set<string>();
  for (const m of messages) {
    if (m.category === "spam") continue;
    if (asksFor(kind, m.text)) asked.add(m.sender);
    if (m.kind === "comment" && m.postId && setupTopic(m.text, m.category) === "price") {
      price.add(m.sender);
      posts.add(m.postId);
    }
  }
  return { asks: asked.size, priceAsks: price.size, pricePosts: posts.size };
}
