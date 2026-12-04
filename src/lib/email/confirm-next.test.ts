import { describe, expect, it } from "vitest";
import { confirmOpenUrl, safeConfirmNext } from "./confirm-next";

describe("safeConfirmNext (confirm-and-open lands only on Waggle's own pages)", () => {
  it("allows the pages Waggle's emails open", () => {
    for (const p of ["/setup/first-post", "/inbox", "/today", "/contacts/ad-leads"]) {
      expect(safeConfirmNext(p)).toBe(p);
    }
    const item = "/inbox/items/0d6f2c1a-3b4e-4f5a-9b8c-7d6e5f4a3b2c";
    expect(safeConfirmNext(item)).toBe(item);
  });
  it("refuses anything else: other sites, other pages, tricks", () => {
    for (const p of [
      "https://evil.example/setup/first-post",
      "//evil.example",
      "/setup/first-post?x=1",
      "/setup/first-post/../../settings",
      "/inbox/items/not-a-uuid",
      "/settings",
      "",
      null,
      undefined,
      42,
    ]) {
      expect(safeConfirmNext(p)).toBeNull();
    }
  });
});

describe("confirmOpenUrl", () => {
  it("carries the token and the page, encoded", () => {
    expect(confirmOpenUrl("https://app.gowaggle.ai/", "a+b", "/setup/first-post")).toBe(
      "https://app.gowaggle.ai/auth/email-confirmed/open?token=a%2Bb&next=%2Fsetup%2Ffirst-post",
    );
  });
  it("falls back to Today for a page not on the list", () => {
    expect(confirmOpenUrl("https://x", "t", "https://evil.example")).toContain("next=%2Ftoday");
  });
});
