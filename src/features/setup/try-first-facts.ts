import "server-only";
import { detailsInQuote } from "@/features/knowledge-base";
import type { DemoFacts } from "./try-first";

// Try it first, server side only (review fix 1, 15 Dec): kept out of try-first.ts, which the
// screen imports, because the knowledge base module brings server-only code with it.

/**
 * Pure (rule 8): only facts whose numbers and contact details are in what the owner wrote (or
 * what the photo said), the same check found facts use. A price the model added on its own is
 * dropped before it's saved.
 */
export function groundedDemoFacts(
  facts: DemoFacts["facts"],
  ownerText: string,
): DemoFacts["facts"] {
  return facts.filter((f) => detailsInQuote(f.content, ownerText));
}
