import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { groundedDemoFacts } = await import("./try-first-facts");

describe("groundedDemoFacts (review fix 1: nothing invented)", () => {
  const said = "Custom cakes in Austin, order 3 days ahead, pickup only";
  it("drops a fact whose price isn't in what the owner wrote", () => {
    const kept = groundedDemoFacts(
      [
        { title: "Prices", content: "Cakes from $40", kind: "price" },
        { title: "Ordering", content: "Order 3 days ahead", kind: "answer" },
        { title: "Pickup", content: "Pickup only", kind: "answer" },
      ],
      said,
    );
    expect(kept.map((f) => f.title)).toEqual(["Ordering", "Pickup"]);
  });
});
