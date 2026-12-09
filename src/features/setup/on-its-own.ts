import { asksForMenu } from "@/features/automations/suggestions";
import { setupTopic } from "./topics";

// Automations round 2 (approved 9 Dec): what the read's messages say for "Waggle can do these on
// its own": how many people asked for the menu, and how many asked about prices in a comment and
// on how many posts. Counted by person (one sender asking twice counts once). Pure, tested.

export interface ReadMessage {
  text: string;
  kind: string;
  category: string | null;
  /** The post a comment is on (null for a DM). */
  postId: string | null;
  /** Who sent it (sender key, else the handle, else the row id). */
  sender: string;
}

export function readAsks(messages: ReadMessage[]): {
  menuAsks: number;
  priceAsks: number;
  pricePosts: number;
} {
  const menu = new Set<string>();
  const price = new Set<string>();
  const posts = new Set<string>();
  for (const m of messages) {
    if (m.category === "spam") continue;
    if (asksForMenu(m.text)) menu.add(m.sender);
    if (m.kind === "comment" && m.postId && setupTopic(m.text, m.category) === "price") {
      price.add(m.sender);
      posts.add(m.postId);
    }
  }
  return { menuAsks: menu.size, priceAsks: price.size, pricePosts: posts.size };
}
