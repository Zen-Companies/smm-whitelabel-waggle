import { describe, expect, it } from "vitest";
import type { SetupItem } from "./model";
import { canConfirm, confirmLabel, pricesToTick, reviewGroups, reviewTitle } from "./review";

const item = (over: Partial<SetupItem>): SetupItem => ({
  id: over.id ?? "x",
  kind: "answer",
  field: null,
  title: "Q?",
  content: "A",
  price: null,
  examples: null,
  source: "assistant",
  clientName: "Claude",
  createdAt: "2026-11-30T10:00:00Z",
  ...over,
});

const hours = item({ id: "h", kind: "business", field: "hours", title: "Hours", content: "7–6" });
const name = item({
  id: "n",
  kind: "business",
  field: "name",
  title: "Business name",
  content: "HB",
});
const flat = item({ id: "p1", kind: "offer", title: "Flat white", content: "", price: "$4.50" });
const loaf = item({ id: "p2", kind: "offer", title: "Sourdough", content: "", price: null });
const cake = item({ id: "p3", kind: "offer", title: "Cake", content: "", price: "$40" });
const wifi = item({ id: "a1", title: "Do you have Wi-Fi?", content: "Yes" });

describe("review: prices are called out", () => {
  it("only offers with a price need their own tick", () => {
    expect(pricesToTick([hours, flat, loaf, cake, wifi]).map((i) => i.id)).toEqual(["p1", "p3"]);
  });

  it("Looks right waits until every price is ticked", () => {
    const all = [hours, flat, loaf, cake, wifi];
    expect(canConfirm(all, [])).toEqual({ ok: false, reason: "prices", unticked: ["p1", "p3"] });
    expect(canConfirm(all, ["p1"])).toEqual({ ok: false, reason: "prices", unticked: ["p3"] });
    expect(canConfirm(all, new Set(["p1", "p3"]))).toEqual({ ok: true });
  });

  it("with no prices, one Looks right does it", () => {
    expect(canConfirm([hours, loaf, wifi], [])).toEqual({ ok: true });
  });

  it("nothing to check: no Looks right", () => {
    expect(canConfirm([], [])).toEqual({ ok: false, reason: "nothing", unticked: [] });
  });

  it("labels the button by what's left", () => {
    expect(confirmLabel({ ok: true }, "Next, what you missed")).toBe(
      "Looks right · Next, what you missed",
    );
    expect(confirmLabel({ ok: false, reason: "prices", unticked: ["a"] }, "x")).toBe(
      "Confirm 1 price first",
    );
    expect(confirmLabel({ ok: false, reason: "prices", unticked: ["a", "b"] }, "x")).toBe(
      "Confirm 2 prices first",
    );
  });
});

describe("reviewGroups", () => {
  it("orders business fields, prices first, newest voice", () => {
    const v1 = item({ id: "v1", kind: "voice", createdAt: "2026-11-30T10:00:00Z" });
    const v2 = item({ id: "v2", kind: "voice", createdAt: "2026-11-30T11:00:00Z" });
    const g = reviewGroups([hours, loaf, wifi, name, flat, v1, v2]);
    expect(g.business.map((i) => i.id)).toEqual(["n", "h"]);
    expect(g.offers.map((i) => i.id)).toEqual(["p1", "p2"]);
    expect(g.answers.map((i) => i.id)).toEqual(["a1"]);
    expect(g.voice?.id).toBe("v2");
  });
});

describe("reviewTitle", () => {
  it("names the AI when one wrote everything", () => {
    expect(reviewTitle([hours, wifi])).toBe("From Claude: check these");
    expect(reviewTitle([hours, item({ clientName: "Grok" })])).toBe("From your AI: check these");
    expect(reviewTitle([item({ source: "paste", clientName: null })])).toBe(
      "From your AI: check these",
    );
  });
});
