import "server-only";
import { FIELD_LABEL, parsePaste } from "@/features/ai-setup";
import { priceLine, type FoundWords } from "./day";
import { kindFromWords } from "./place";
import type { NewFact } from "./reader";

// "Ask my AI" (board, 2b; approved 17 Dec): the answer the owner pasted from their own AI, read by
// the same parser as "Set up with your AI", without an AI call of ours. Its facts wait "to check"
// like every other thing's. Pure.

/** Fewer than this found in the asked-for shape: it's ordinary words, and read as those. */
const SHAPED = 3;

export function factsFromAnswer(
  text: string,
): { found: FoundWords; facts: NewFact[]; style: string | null } | null {
  const { business, offers, voice, answers } = parsePaste(text);
  if (Object.keys(business).length + offers.length + answers.length < SHAPED) return null;
  const facts: NewFact[] = [];
  const field = (key: "type" | "address" | "area" | "contact", kind: NewFact["kind"]) => {
    const content = business[key];
    if (content) facts.push({ title: FIELD_LABEL[key], content, kind });
  };
  const priced = offers.filter((o) => o.price);
  const rest = offers.filter((o) => !o.price);
  if (priced.length) {
    facts.push({
      title: "Prices",
      content: priced.map((o) => priceLine(o.item, o.price!)).join("\n"),
      kind: "price",
    });
  }
  if (rest.length) {
    facts.push({
      title: "What we offer",
      content: rest.map((o) => o.item).join(", "),
      kind: "answer",
    });
  }
  if (business.hours)
    facts.push({ title: "Opening hours", content: business.hours, kind: "hours" });
  field("type", "answer");
  field("address", "address");
  field("area", "answer");
  field("contact", "contact");
  for (const a of answers) facts.push({ title: a.question, content: a.answer, kind: "answer" });
  return {
    found: {
      name: business.name ?? null,
      kind: business.type ? kindFromWords(business.type) : null,
    },
    facts,
    style: voice?.tone ?? null,
  };
}
