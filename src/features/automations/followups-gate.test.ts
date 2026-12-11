import { describe, expect, it, vi } from "vitest";

// M3 (owner, 11 Dec): automations are on every plan, except "Follow up quiet leads", which stays
// Team and Business (decision 19). Its save is still refused on a plan without it.

const saveFollowups = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/features/billing", () => ({
  planAllowsFollowUps: vi.fn(async () => false),
  upgradeLine: () => "Follow-ups come with Team.",
}));
vi.mock("@/features/tenants", () => ({
  NOT_ALLOWED: "Not allowed.",
  getTenantFor: vi.fn(async () => ({
    id: "t1",
    userId: "u1",
    role: "owner",
    zernioProfileId: "p1",
  })),
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/social", () => ({ getSocialProvider: vi.fn() }));
vi.mock("@/lib/supabase/service", () => ({ getServiceClient: () => ({}) }));
vi.mock("./quiet-leads-store", () => ({ saveFollowups }));
vi.mock("./holds-store", () => ({
  automationsPaused: vi.fn(),
  clearHolds: vi.fn(),
  heldIds: vi.fn(),
  holdWhilePaused: vi.fn(),
}));

const { saveFollowupsAction } = await import("./actions");

describe("Follow up quiet leads stays Team and Business", () => {
  it("is refused on a plan without it, and nothing is made", async () => {
    const form = new FormData();
    form.set("enabled", "on");
    form.set("waitHours", "12");
    form.set("message", "Still keen? Happy to help.");
    const r = await saveFollowupsAction({}, form);
    expect(r).toMatchObject({ error: expect.stringContaining("See Your plan.") });
    expect(saveFollowups).not.toHaveBeenCalled();
  });
});
