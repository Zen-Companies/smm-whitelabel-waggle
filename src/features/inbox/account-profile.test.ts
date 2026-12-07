import { describe, expect, it } from "vitest";
import { accountProfileId } from "./ingest";

describe("accountProfileId (hotfix 8 Dec: Zernio's replayed deliveries have no profiles)", () => {
  it("reads the account's profileId", () => {
    expect(
      accountProfileId({
        event: "account.connected",
        account: { accountId: "a1", profileId: "6b16d8b4fa8d1dcf93476cea", platform: "instagram" },
      }),
    ).toBe("6b16d8b4fa8d1dcf93476cea");
  });
  it("is null when there is no account profile", () => {
    expect(accountProfileId({ event: "comment.received", comment: {} })).toBeNull();
    expect(accountProfileId(null)).toBeNull();
    expect(accountProfileId({ account: { profileId: "" } })).toBeNull();
  });
});
