import { describe, expect, it } from "vitest";
import { MockSocialProvider } from "./mock";

describe("mock sample inbox (local onboarding testing)", () => {
  it("is off by default: a mock connect adds no account and no messages", async () => {
    const m = new MockSocialProvider("http://localhost:3000");
    await m.getConnectUrl({
      platform: "facebook",
      profileId: "p1",
      redirectUrl: "http://x/connect",
    });
    expect((await m.getAccountsHealth({ profileId: "p1" })).accounts).toEqual([]);
    expect(await m.listConversations()).toEqual([]);
  });

  it("when on, connect adds one healthy account per platform and the café's inbox", async () => {
    const m = new MockSocialProvider("http://localhost:3000", { sampleInbox: true });
    await m.getConnectUrl({ platform: "facebook", profileId: "p1", redirectUrl: "http://x/c" });
    await m.getConnectUrl({ platform: "facebook", profileId: "p1", redirectUrl: "http://x/c" });
    const { accounts, complete } = await m.getAccountsHealth({ profileId: "p1" });
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ platform: "facebook", status: "healthy" });
    expect(complete).toBe(false);
    expect((await m.getAccountsHealth({ profileId: "p2" })).accounts).toEqual([]);
    expect(await m.listConversations()).toHaveLength(7);
  });
});
