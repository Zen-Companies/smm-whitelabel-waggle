import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/billing", () => ({
  appUrl: (path: string) => `https://app.gowaggle.ai${path}`,
  loadBilling: vi.fn(),
  loadReplyLimit: vi.fn(),
}));

const { payLinkOf } = await import("./snapshot");

const link = "https://invoice.stripe.com/i/acct_1/test_abc";

describe("payLinkOf (waggle_pay_link, 30 Nov)", () => {
  it("the stored hosted page when it is this failure's invoice", () => {
    expect(payLinkOf({ pay_link: link, pay_link_invoice: "in_1" }, { invoice: "in_1" })).toBe(link);
    // The failure didn't name an invoice: the stored one.
    expect(payLinkOf({ pay_link: link, pay_link_invoice: "in_1" }, {})).toBe(link);
  });

  it("Your plan when the page is another invoice's, or not stored yet", () => {
    expect(payLinkOf({ pay_link: link, pay_link_invoice: "in_old" }, { invoice: "in_2" })).toBe(
      "https://app.gowaggle.ai/plan",
    );
    expect(payLinkOf({ pay_link: null, pay_link_invoice: null }, { invoice: "in_2" })).toBe(
      "https://app.gowaggle.ai/plan",
    );
    expect(payLinkOf(null, {})).toBe("https://app.gowaggle.ai/plan");
  });
});
