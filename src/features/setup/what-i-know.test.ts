import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { knowFactsOf } = await import("./what-i-know");

const row = (over: Partial<Record<string, unknown>>) => ({
  id: "k1",
  title: "Opening hours",
  content: "Mon–Sat 9am–6pm",
  found_kind: null,
  found_source: null,
  needs_check: false,
  ...over,
});

describe("What I know (approved 2 Dec)", () => {
  it("lists hours, address, contact and prices, missing ones empty, found ones with a source", () => {
    const facts = knowFactsOf([
      row({}),
      row({
        id: "k2",
        title: "Prices",
        content: "Haircut $25",
        needs_check: true,
        found_source: "facebook_page",
      }),
    ] as never);
    expect(facts.map((f) => f.field)).toEqual(["hours", "address", "contact", "price"]);
    expect(facts[0]).toMatchObject({ entryId: "k1", value: "Mon–Sat 9am–6pm", from: null });
    expect(facts[1]).toMatchObject({ label: "Address", entryId: null, value: null });
    expect(facts[3]).toMatchObject({ value: "Haircut $25", from: "from Facebook" });
  });
});

describe("Try it first facts (review fix 6)", () => {
  it("are labelled as what the owner told Waggle, not as Instagram", () => {
    const facts = knowFactsOf([
      row({
        title: "Prices",
        content: "Cakes from $45",
        needs_check: true,
        found_source: "owner_demo",
      }),
    ] as never);
    expect(facts.find((f) => f.field === "price")?.from).toBe("from what you told me");
  });
});
