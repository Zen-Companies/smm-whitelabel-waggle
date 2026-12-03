import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";

// Staff → Plans saved (QA, 25 Nov): Stripe Checkout's line under a plan comes from the plans as
// staff set them. Mocked Stripe: nothing leaves.

vi.mock("server-only", () => ({}));
const captureException = vi.fn();
vi.mock("@sentry/nextjs", () => ({
  captureException: (...a: unknown[]) => captureException(...a),
}));

const { syncPlanProducts } = await import("./stripe-client");
const { PLANS } = await import("./plans");
const { planProductDescription } = await import("./catalog");

function fakeStripe(descriptions: Record<string, string>) {
  const update = vi.fn(async () => ({}));
  const list = vi.fn(async ({ lookup_keys }: { lookup_keys: string[] }) => {
    const key = lookup_keys[0]!;
    const plan = key.replace(/^waggle_/, "").replace(/_monthly$/, "");
    return {
      data: [{ product: { id: `prod_${plan}`, deleted: false, description: descriptions[plan] } }],
    };
  });
  return {
    client: { prices: { list }, products: { update } } as unknown as Stripe,
    update,
  };
}

describe("syncing plan products to Stripe", () => {
  it("writes only a description that differs from the plans", async () => {
    const plans = { ...PLANS, solo: { ...PLANS.solo, accounts: 3, replies: 300 } };
    const s = fakeStripe({
      solo: "3 connected accounts, about 200 AI replies a month.",
      business: planProductDescription(PLANS.business),
      team: planProductDescription(PLANS.team),
    });
    expect(await syncPlanProducts(s.client, plans)).toBe(1);
    expect(s.update).toHaveBeenCalledWith("prod_solo", {
      description: planProductDescription(plans.solo),
    });
  });

  it("says what Waggle does and what the plan includes (3 Dec)", () => {
    const solo = { ...PLANS.solo, name: "Solo", accounts: 3, replies: 300 };
    expect(planProductDescription(solo)).toBe(
      "Waggle answers your Instagram, Facebook and TikTok comments and DMs for you. Solo: 3 platforms (then $10 each), about 300 AI replies a month, and Worker Bee replies on its own once you trust it. Cancel any time in Your plan.",
    );
    const team = {
      ...PLANS.business,
      name: "Team",
      accounts: 6,
      replies: 750,
      features: { ...PLANS.business.features, team: true, leadsFlagged: true, autoReply: true },
    };
    expect(planProductDescription(team)).toBe(
      "Waggle answers your Instagram, Facebook and TikTok comments and DMs for you and your team. Team: 6 platforms (then $10 each), about 750 AI replies a month, team members with their own logins, leads and complaints flagged, and Worker Bee replies on its own once you trust it. Cancel any time in Your plan.",
    );
  });

  it("never throws: a Stripe error is reported and the rest still sync", async () => {
    const s = fakeStripe({});
    s.update.mockRejectedValueOnce(new Error("down"));
    expect(await syncPlanProducts(s.client, PLANS)).toBe(2);
    expect(captureException).toHaveBeenCalledTimes(1);
  });
});
