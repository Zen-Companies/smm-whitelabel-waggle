import { describe, expect, it } from "vitest";
import { offerCopy } from "./free-month-offer";
import { PLANS } from "./plans";

const chargeOn = "December 27";

describe("/plan as the free-month offer (approved 1 Dec)", () => {
  it("the heading, the line, the ticks and Why a card?", () => {
    const c = offerCopy(PLANS, { pick: "solo", chargeOn });
    expect(c.done).toBe("Tour done");
    expect(c.title).toBe("Now do this with your real customers");
    expect(c.body).toBe(
      "Start your free month, connect your accounts, and Waggle reads the last 30 days you missed.",
    );
    expect(c.ticks).toEqual([
      "We email you before the first charge",
      "Cancel anytime, one tap",
      "$1 card check, released",
    ]);
    expect(c.why).toBe("So your accounts stay connected without a break when the month ends.");
    expect(c.refused).toBeNull();
  });

  it("Solo (Most picked) and Team side by side, with the first charge date", () => {
    const [solo, team] = offerCopy(PLANS, { pick: "solo", chargeOn }).cards;
    expect(solo).toEqual({
      plan: "solo",
      name: "Solo",
      limits: "3 accounts · ~300 replies",
      price: "$0 today · $49 on December 27",
      highlighted: true,
      badge: "Most picked",
      label: "Start my free month",
    });
    expect(team).toMatchObject({
      plan: "business",
      name: "Team",
      limits: "6 accounts · ~750 replies",
      price: "$0 today · $99 on December 27",
      highlighted: false,
      badge: null,
      label: "Start my free month",
    });
  });

  it("the plan picked at sign-up is the highlighted one", () => {
    const cards = offerCopy(PLANS, { pick: "business", chargeOn }).cards;
    expect(cards.map((c) => c.highlighted)).toEqual([false, true]);
  });

  it("a promotion's longer free time and no known date", () => {
    const c = offerCopy(PLANS, { pick: "solo", chargeOn: null, trialDays: 60 });
    expect(c.cards[0].label).toBe("Start my 60 free days");
    expect(c.cards[0].price).toBe("$0 today · then $49/month");
  });

  it("a plan off sale isn't offered; the pick falls back to what is", () => {
    const off = { ...PLANS, business: { ...PLANS.business, forSale: false } };
    const c = offerCopy(off, { pick: "business", chargeOn });
    expect(c.cards.map((x) => x.plan)).toEqual(["solo"]);
    expect(c.cards[0].highlighted).toBe(true);
  });

  it("#125's refused card: said in place, Use another card on the highlighted plan", () => {
    const c = offerCopy(PLANS, { pick: "solo", chargeOn, cardRefused: true });
    expect(c.refused).toEqual({
      title: "This card can’t be used for the free month.",
      body: "Please use a debit or credit card.",
      note: "Nothing was charged.",
    });
    expect(c.cards.map((x) => x.label)).toEqual(["Use another card", "Start my free month"]);
  });
});
