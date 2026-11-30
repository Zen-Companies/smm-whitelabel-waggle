import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceClient } from "@/lib/supabase/service";

// A connect refused for the plan's accounts (no Free plan, 30 Nov): Free keeps its pop-up, a new
// organization's free month gets "Start Solo now" naming the platform, a paid plan gets none.

vi.mock("server-only", () => ({}));
const billing = vi.hoisted(() => ({
  accountLimitKind: vi.fn<() => Promise<"free" | "free_month" | "plan">>(),
  upgradeHref: (reason: string, here: string, extra: Record<string, string>) =>
    `${here}?upgrade=${reason}&platform=${extra.platform}`,
}));
vi.mock("@/features/billing", () => billing);

const { limitPopupHref } = await import("./free-full");

const db = {} as ServiceClient;
const tenant = { id: "t1", organizationId: "o1" };

describe("limitPopupHref", () => {
  beforeEach(() => vi.clearAllMocks());

  it("free month: the Start Solo now pop-up over the page, naming the tapped platform", async () => {
    billing.accountLimitKind.mockResolvedValue("free_month");
    await expect(limitPopupHref(db, tenant, "/settings/accounts", "facebook")).resolves.toBe(
      "/settings/accounts?upgrade=accounts&platform=facebook",
    );
  });

  it("a paid plan: no pop-up (the accounts-in-use line instead)", async () => {
    billing.accountLimitKind.mockResolvedValue("plan");
    await expect(limitPopupHref(db, tenant, "/settings/accounts", "facebook")).resolves.toBe(null);
  });
});
