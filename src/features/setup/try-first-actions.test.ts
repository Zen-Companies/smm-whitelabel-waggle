import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const captureMessage = vi.fn();
const captureException = vi.fn();
vi.mock("@sentry/nextjs", () => ({ captureException, captureMessage }));
const makeBrandForTry = vi.fn(async () => {});
vi.mock("./actions", () => ({ makeBrandForTry }));
vi.mock("@/features/tenants", () => ({
  getTenantFor: vi.fn(async () => ({
    id: "t1",
    userId: "u1",
    organizationId: "o1",
    name: "Sweet Bee Cakes",
  })),
}));
const generateObject = vi.fn();
const loadTenantAiSpend = vi.fn(async () => ({ level: "ok" }));
vi.mock("@/lib/llm", () => ({
  getPracticeLlmClientOrNull: () => ({ generateObject, embed: vi.fn() }),
  loadTenantAiSpend,
}));
const generateDraft = vi.fn();
vi.mock("@/features/drafting", () => ({ generateDraft }));
const retrieveKbEntries = vi.fn(async () => []);
vi.mock("@/features/knowledge-base", async () => ({
  detailsInQuote: (
    await vi.importActual<typeof import("@/features/knowledge-base/found-facts")>(
      "@/features/knowledge-base/found-facts",
    )
  ).detailsInQuote,
  retrieveKbEntries,
  embedEntry: vi.fn(async () => "embedded"),
  pendingGoogleFacts: () => [],
}));
vi.mock("@/features/knowledge-base/know-faster-data", () => ({ loadKnowFaster: vi.fn() }));
vi.mock("@/features/knowledge-base/listing-actions", () => ({ addWebsiteAction: vi.fn() }));
vi.mock("@/features/knowledge-base/listing-run", () => ({
  answerListing: vi.fn(),
  searchListingAgain: vi.fn(),
}));
vi.mock("@/lib/journey", () => ({ recordJourney: vi.fn() }));
vi.mock("@/lib/places", () => ({ getPlacesClient: () => null }));
vi.mock("@/lib/social", () => ({ getSocialProvider: vi.fn() }));
const fromCalls: string[] = [];
vi.mock("@/lib/supabase/service", () => ({
  getServiceClient: () => ({
    from: (table: string) => {
      fromCalls.push(table);
      const chain: Record<string, unknown> = {};
      for (const m of [
        "select",
        "eq",
        "gte",
        "limit",
        "insert",
        "delete",
        "upsert",
        "in",
        "is",
        "or",
      ]) {
        chain[m] = () => chain;
      }
      chain.maybeSingle = async () => ({ data: null });
      chain.then = (r: (v: unknown) => unknown) =>
        r({
          data: table === "kb_entries" ? [{ id: "k1", title: "Cakes", content: "$45" }] : [],
          count: 0,
          error: null,
        });
      return chain;
    },
  }),
}));

const { tellWaggle, readPricePhoto, askWaggle } = await import("./try-first-actions");
const { SAMPLE_CAFE } = await import("./try-first");

beforeEach(() => {
  vi.clearAllMocks();
  fromCalls.length = 0;
});

describe("Try it first actions (board approved 15 Dec)", () => {
  it("a thin sentence asks for more: no business made, no AI, nothing saved", async () => {
    expect(await tellWaggle("I sell stuff")).toEqual({ ok: false, reason: "thin" });
    expect(makeBrandForTry).not.toHaveBeenCalled();
    expect(generateObject).not.toHaveBeenCalled();
    expect(fromCalls).toHaveLength(0);
  });

  it("a photo that's too big or not an image is refused before any AI", async () => {
    const big = new FormData();
    big.set(
      "photo",
      new File([new Uint8Array(6 * 1024 * 1024)], "menu.jpg", { type: "image/jpeg" }),
    );
    const pdf = new FormData();
    pdf.set("photo", new File(["x"], "menu.pdf", { type: "application/pdf" }));
    expect(await readPricePhoto(big)).toEqual({ ok: false });
    expect(await readPricePhoto(pdf)).toEqual({ ok: false });
    expect(generateObject).not.toHaveBeenCalled();
  });

  it("the sample café answers from its own facts and never searches or saves the business's", async () => {
    generateDraft.mockResolvedValue({
      result: { reply: "A latte is $4.50." },
      needsHuman: false,
    });
    const r = await askWaggle({ question: "How much is a latte?", sample: true });
    expect(r).toEqual({ ok: true, reply: "A latte is $4.50.", checkWithOwner: false });
    expect(retrieveKbEntries).not.toHaveBeenCalled();
    expect(generateDraft.mock.calls[0]![1]).toMatchObject({
      facts: SAMPLE_CAFE.facts,
      businessName: "Harbour Bean Café",
    });
    expect(fromCalls).not.toContain("kb_entries");
  });

  it("not covered by the facts: the owner-check answer, nothing invented", async () => {
    generateDraft.mockResolvedValue({ result: { reply: "Yes we do!" }, needsHuman: true });
    const r = await askWaggle({ question: "Do you do vegan cakes?" });
    expect(r).toEqual({
      ok: true,
      reply: "Good question! Let me check with the owner and get back to you.",
      checkWithOwner: true,
    });
  });

  it("a reply in the conversation: earlier turns go to the reply engine as the DM thread", async () => {
    generateDraft.mockResolvedValue({
      result: { reply: "Yes, Saturday works." },
      needsHuman: false,
    });
    const history = [
      { from: "customer", text: "Can I order a cake?" },
      { from: "business", text: "Yes, from $45." },
    ];
    const r = await askWaggle({ question: "For Saturday?", history });
    expect(r).toMatchObject({ ok: true, reply: "Yes, Saturday works." });
    expect(generateDraft.mock.calls[0]![1]).toMatchObject({ text: "For Saturday?", history });
  });

  it("past 3 questions, or a bad thread: refused before any AI", async () => {
    const turn = (n: number) => [
      { from: "customer", text: `Q${n}` },
      { from: "business", text: `A${n}` },
    ];
    expect(
      await askWaggle({ question: "Q4", history: [...turn(1), ...turn(2), ...turn(3)] }),
    ).toMatchObject({ ok: false });
    expect(
      await askWaggle({ question: "Q2", history: [{ from: "owner", text: "x" }] }),
    ).toMatchObject({ ok: false });
    expect(generateDraft).not.toHaveBeenCalled();
  });
});

describe("review fixes 4 and 5", () => {
  it("the monthly AI cap reached: no demo AI call, the usual failure", async () => {
    loadTenantAiSpend.mockResolvedValue({ level: "reached" } as never);
    expect(await tellWaggle("Custom cakes in Austin from $45, pickup only")).toEqual({
      ok: false,
      reason: "failed",
    });
    expect(await askWaggle({ question: "Do you deliver?" })).toEqual({
      ok: false,
      reason: "failed",
    });
    const form = new FormData();
    form.set("photo", new File([new Uint8Array(10)], "p.jpg", { type: "image/jpeg" }));
    expect(await readPricePhoto(form)).toEqual({ ok: false });
    expect(generateObject).not.toHaveBeenCalled();
    expect(generateDraft).not.toHaveBeenCalled();
    loadTenantAiSpend.mockResolvedValue({ level: "ok" } as never);
  });

  it("a price list photo's 20 lines go through, not as too thin", async () => {
    generateObject
      .mockResolvedValueOnce({
        object: {
          facts: [{ title: "Cakes", content: "Chocolate cake six inch .. $45", kind: "price" }],
        },
      })
      .mockResolvedValueOnce({ object: { questions: ["a?", "b?", "c?"] } });
    const text = Array.from({ length: 20 }, () => "Chocolate cake six inch .. $45").join("\n");
    const r = await tellWaggle({ text, source: "photo" });
    expect(r).toEqual({ ok: true, questions: ["a?", "b?", "c?"] });
  });
});
