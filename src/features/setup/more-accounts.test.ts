import { describe, expect, it, vi } from "vitest";

vi.mock("./answer-actions", () => ({ recordAnswerStep: vi.fn() }));
const { planHrefFor } = await import("./more-accounts");
const { connectAfterPlatform } = await import("@/features/accounts/connect-after-plan");

describe("the + chips (Free flow, 1 Dec)", () => {
  it("a chip opens /plan with its platform; +N more opens /plan", () => {
    expect(planHrefFor("tiktok")).toBe("/connect-more?connect=tiktok");
    expect(planHrefFor(null)).toBe("/connect-more");
  });
  it("only a real platform is connected after paying", () => {
    expect(connectAfterPlatform("tiktok")).toBe("tiktok");
    expect(connectAfterPlatform(["facebook", "x"])).toBe("facebook");
    expect(connectAfterPlatform("evil")).toBeNull();
    expect(connectAfterPlatform(undefined)).toBeNull();
  });
});
