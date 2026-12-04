import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe("staff admins skip the no-plan and onboarding gates (hotfix 4 Dec)", () => {
  it("only the admin staff role", async () => {
    const { bypassesGates } = await import("./staff");
    expect(bypassesGates("admin")).toBe(true);
    for (const r of ["developer", "support", "viewer", null] as const) {
      expect(bypassesGates(r)).toBe(false);
    }
  });
});
