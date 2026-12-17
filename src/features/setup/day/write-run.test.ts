import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
const generateDraft = vi.fn();
vi.mock("@/features/drafting", () => ({ generateDraft }));
vi.mock("@/features/publishing/client", async () => ({
  inventedNumbers: (
    await vi.importActual<typeof import("@/features/publishing/caption")>(
      "@/features/publishing/caption",
    )
  ).inventedNumbers,
}));
vi.mock("./store", () => ({ loadDayFacts: vi.fn(), loadLine: vi.fn(), loadThings: vi.fn() }));
const { answerFrom } = await import("./write-run");

const facts = [
  { id: "f1", title: "Prices", content: "Birthday cake: $45", kind: "price", thingId: "t" },
];
const things = [
  {
    id: "t",
    kind: "link" as const,
    label: "bee.com",
    found: {
      name: "Sweet Bee Cakes",
      tone: "warm and short",
      style: "Short.",
      language: "English",
    },
  },
];
const ask = (draft: { reply: string; needsHuman?: boolean; issues?: string[] }) => {
  generateDraft.mockResolvedValueOnce({
    result: { reply: draft.reply },
    needsHuman: draft.needsHuman ?? false,
    issues: draft.issues ?? [],
  });
  return answerFrom(
    { db: {} as never, llm: {} as never },
    {
      tenantId: "t1",
      channel: "message",
      question: "How much is a birthday cake?",
      facts,
      things,
    },
  );
};

describe("answerFrom: the real reply engine, the owner's facts only", () => {
  it("their facts, their name, their style; nothing searched", async () => {
    expect(await ask({ reply: "Birthday cakes are $45!" })).toEqual({
      reply: "Birthday cakes are $45!",
      needsOwner: false,
      checkFirst: false,
      held: false,
    });
    expect(generateDraft.mock.calls[0]![1]).toMatchObject({
      businessName: "Sweet Bee Cakes",
      facts: [{ id: "f1", content: "Birthday cake: $45" }],
      voice: { tone: "Short.", examples: [] },
    });
  });

  it("our own words leaking never reach the screen", async () => {
    expect(await ask({ reply: "The business  info doesn't say, but $45" })).toMatchObject({
      reply: "Good question! Let me check with the owner and get back to you.",
      checkFirst: true,
      held: true,
    });
  });

  it("the engine wants the owner, but it answers from a fact: shown, to be checked first", async () => {
    expect(
      await ask({ reply: "They're $45. I'll check Saturday for you!", needsHuman: true }),
    ).toMatchObject({ reply: "They're $45. I'll check Saturday for you!", checkFirst: true });
  });

  it('only "let me check", a price nobody gave, or an issue found: the owner\'s to answer', async () => {
    for (const draft of [
      { reply: "Let me check and get back to you.", needsHuman: true },
      { reply: "They're $30." },
      { reply: "They're €45." },
      { reply: "Birthday cakes are $45!", issues: ["ungrounded_amount"] },
      { reply: " " },
    ]) {
      expect(await ask(draft)).toMatchObject({ reply: null, needsOwner: true });
    }
  });
});
