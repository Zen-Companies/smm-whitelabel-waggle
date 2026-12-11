import { beforeEach, describe, expect, it, vi } from "vitest";

// M3 (owner, 11 Dec): automations are on every plan. "Some replies can go out on their own"
// switches them on for a business without a card too; Zernio is mocked (rule 14).

const created: unknown[] = [];
const audits: { action: string; details: Record<string, unknown> }[] = [];
const orgOnFree = vi.fn(async () => true);

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/features/billing", () => ({ orgOnFree }));
vi.mock("@/features/tenants", () => ({
  getTenantFor: vi.fn(async () => ({
    id: "t1",
    userId: "u1",
    role: "owner",
    organizationId: "o1",
    zernioProfileId: "p1",
  })),
}));
vi.mock("@/lib/audit", () => ({
  writeAudit: vi.fn(
    async (_db: unknown, e: { action: string; details: Record<string, unknown> }) => {
      audits.push(e);
    },
  ),
}));
vi.mock("@/lib/social", () => ({
  getSocialProvider: () => ({
    listCommentAutomations: vi.fn(async () => []),
    createCommentAutomation: vi.fn(async (input: unknown) => {
      created.push(input);
      return { id: `a${created.length}` };
    }),
  }),
}));
vi.mock("./suggestions-store", () => ({
  SUGGESTIONS_DECIDED: "automation_suggestions_decided",
  suggestionsDecided: vi.fn(async () => false),
}));
vi.mock("./holds-store", () => ({
  automationsPaused: vi.fn(async () => false),
  heldIds: vi.fn(async () => new Set<string>()),
  holdWhilePaused: vi.fn(),
}));
vi.mock("@/lib/supabase/service", () => {
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({ data: { platform: "instagram" }, error: null }),
  };
  return { getServiceClient: () => ({ from: () => chain }) };
});

const { decideSuggestionsAction } = await import("./suggestion-actions");

beforeEach(() => {
  created.length = 0;
  audits.length = 0;
});

describe("switching suggestions on (M3: every plan)", () => {
  it("a business without a card switches them on, with no free-month offer", async () => {
    const r = await decideSuggestionsAction({
      decision: "on",
      accountId: "zacc1",
      picks: [{ kind: "menu", message: "Here is our menu." }],
    });
    expect(r).toEqual({ ok: true, on: 1 });
    expect(created).toHaveLength(1);
    expect(r).not.toHaveProperty("needsTrial");
    expect(audits.map((a) => a.action)).toContain("automation_created");
  });

  it("never asks the plan", async () => {
    await decideSuggestionsAction({
      decision: "on",
      accountId: "zacc1",
      picks: [{ kind: "giveaway", message: "Thanks!" }],
    });
    expect(orgOnFree).not.toHaveBeenCalled();
  });
});
