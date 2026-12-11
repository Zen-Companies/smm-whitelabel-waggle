import {
  asksFor,
  type OneAnswerKind,
  type SuggestionsScreen,
} from "@/features/automations/suggestions";
import type { CatchUpPhase } from "@/features/catch-up/reveal-data";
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

/**
 * Pure (onboarding P2, 11 Dec): the screen's data loads once the read is sorted, not only while
 * it's "ready": a read can go back from ready to writing replies (finish.ts), and the screen
 * mustn't disappear and come back with it.
 */
export function readSorted(phase: CatchUpPhase): boolean {
  return phase === "drafting" || phase === "ready";
}

/**
 * Pure (onboarding PB, owner 11 Dec): the screen shows only with something to switch on. The
 * prices line alone (nothing to switch) skips it.
 */
export function hasSuggestions(screen: SuggestionsScreen | null): screen is SuggestionsScreen {
  return !!screen && screen.suggestions.length > 0;
}
