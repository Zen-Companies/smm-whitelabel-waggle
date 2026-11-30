import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceClient } from "@/lib/supabase/service";

// A connect refused for the plan's accounts: Free keeps its pop-up; a paid plan, and the free
// month (the full plan since Jason's 30 Nov rules: the 4th account is an extra, nothing charged
// until the first bill), get the "accounts all in use" line in place instead.

vi.mock("server-only", () => ({}));
const billing = vi.hoisted(() => ({
  accountLimitKind: vi.fn<() => Promise<"free" | "plan">>(),
  upgradeHref: (reason: string, here: string, extra: Record<string, string>) =>
    `${here}?upgrade=${reason}&platform=${extra.platform}`,
}));
vi.mock("@/features/billing", () => billing);

const { limitPopupHref } = await import("./free-full");

const db = {} as ServiceClient;
const tenant = { id: "t1", organizationId: "o1" };

describe("limitPopupHref", () => {
  beforeEach(() => vi.clearAllMocks());

  it("a paid plan or a free month: no pop-up (the accounts-in-use line with the extra instead)", async () => {
    billing.accountLimitKind.mockResolvedValue("plan");
    await expect(limitPopupHref(db, tenant, "/settings/accounts", "facebook")).resolves.toBe(null);
  });
});
