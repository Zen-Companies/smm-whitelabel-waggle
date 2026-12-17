import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// The parser and prompt themselves, as "Set up with your AI" exports them.
vi.mock("@/features/ai-setup", async () => ({
  ...(await vi.importActual<object>("@/features/ai-setup/paste")),
  ...(await vi.importActual<object>("@/features/ai-setup/model")),
}));
const { factsFromAnswer } = await import("./ai-answer");
const { pastePrompt } = await import("@/features/ai-setup");

const ANSWER = `BUSINESS
Name: Sweet Bee Cakes
Type: Bakery
Address: 12 Main St, Austin
Hours: Tue–Sat 9am–5pm

WHAT WE OFFER
- Birthday cake | $45
- Cupcakes | $3
- Cake tasting |

VOICE
Tone: Warm and short
Example: Do you deliver? => Pickup only, sorry!
Example: How much? => From $45!
Example: Open Sunday? => Closed Sundays!

ANSWERS
Q: How early do I order?
A: 3 days ahead.`;

describe("Ask my AI (2b)", () => {
  it("the asked-for shape becomes facts, with no AI call of ours", () => {
    const r = factsFromAnswer(ANSWER)!;
    expect(r.found).toEqual({ name: "Sweet Bee Cakes", kind: "food" });
    expect(r.style).toBe("Warm and short");
    expect(r.facts.map((f) => `${f.kind}|${f.title}|${f.content}`)).toEqual([
      "price|Prices|Birthday cake: $45\nCupcakes: $3",
      "answer|What we offer|Cake tasting",
      "hours|Opening hours|Tue–Sat 9am–5pm",
      "answer|Type of business|Bakery",
      "address|Address|12 Main St, Austin",
      "answer|How early do I order?|3 days ahead.",
    ]);
  });

  it("ordinary words (or the prompt pasted back) aren't that shape: read as words instead", () => {
    expect(factsFromAnswer("We make custom cakes in Austin, from $45. Pickup only.")).toBeNull();
    expect(
      factsFromAnswer("Sure! Here's what I know.\nContact: hi@bee.com\nWe bake cakes"),
    ).toBeNull();
    expect(factsFromAnswer(pastePrompt({ businessName: null, questions: [] }))).toBeNull();
  });
});
