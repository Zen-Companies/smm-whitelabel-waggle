import { describe, expect, it } from "vitest";
import { MockSocialProvider, resolveSocialProviderMode } from "./mock";

describe("resolveSocialProviderMode", () => {
  it("defaults to mock under Vitest and Zernio otherwise", () => {
    expect(resolveSocialProviderMode({ VITEST: "true" })).toBe("mock");
    expect(resolveSocialProviderMode({})).toBe("zernio");
  });

  it("the env switch wins", () => {
    expect(resolveSocialProviderMode({ SOCIAL_PROVIDER_MODE: "mock" })).toBe("mock");
    expect(resolveSocialProviderMode({ SOCIAL_PROVIDER_MODE: "Zernio", VITEST: "1" })).toBe(
      "zernio",
    );
  });

  it("rejects unknown values and mock in production", () => {
    expect(() => resolveSocialProviderMode({ SOCIAL_PROVIDER_MODE: "fake" })).toThrow();
    expect(() =>
      resolveSocialProviderMode({ SOCIAL_PROVIDER_MODE: "mock", VERCEL_ENV: "production" }),
    ).toThrow(/production/);
  });
});

describe("MockSocialProvider", () => {
  it("replays a send with the same idempotency key", async () => {
    const social = new MockSocialProvider();
    const input = { accountId: "a", conversationId: "c", message: "hi", idempotencyKey: "k1" };
    const first = await social.sendDm(input);
    const again = await social.sendDm(input);
    expect(again).toEqual(first);
    expect(social.sends).toHaveLength(1);
    expect(await social.listConversationMessages({ conversationId: "c", accountId: "a" })).toEqual([
      expect.objectContaining({ id: first.providerMessageId, direction: "outgoing" }),
    ]);
  });

  it("connect returns to the app and profiles are stable per tenant", async () => {
    const social = new MockSocialProvider();
    const { authUrl } = await social.getConnectUrl({
      platform: "instagram",
      profileId: "p",
      redirectUrl: "http://localhost:3000/settings?connecting=instagram",
    });
    expect(authUrl).toBe("http://localhost:3000/settings?connecting=instagram&mock_connect=1");
    const a = await social.createProfile({ name: "x", externalId: "t1" });
    const b = await social.createProfile({ name: "y", externalId: "t1" });
    expect(a.profileId).toBe(b.profileId);
  });
});

describe("headless Facebook (one Page per business)", () => {
  it("comes back asking for a Page, lists three, and connects only the one picked", async () => {
    const social = new MockSocialProvider(undefined, { sampleInbox: true });
    const { authUrl } = await social.getConnectUrl({
      platform: "facebook",
      profileId: "prof1",
      redirectUrl: "http://localhost:3000/connect/facebook/return?via=here",
      headless: true,
    });
    const back = new URL(authUrl);
    expect(back.pathname).toBe("/connect/facebook/return");
    expect(back.searchParams.get("step")).toBe("select_page");
    expect(back.searchParams.get("via")).toBe("here");
    // Encoded twice on the wire, like Zernio.
    expect(JSON.parse(decodeURIComponent(back.searchParams.get("userProfile")!))).toMatchObject({
      name: "Sam Reyes",
    });
    const tokens = {
      profileId: "prof1",
      tempToken: back.searchParams.get("tempToken")!,
      connectToken: back.searchParams.get("connect_token")!,
    };
    const { pages } = await social.listFacebookPages(tokens);
    expect(pages.map((p) => p.name)).toEqual([
      "Harbour Bean Café",
      "Harbour Bean Roastery",
      "Sam Reyes Photography",
    ]);
    // Nothing connected before the pick.
    expect((await social.getAccountsHealth({ profileId: "prof1" })).accounts).toEqual([]);
    const account = await social.selectFacebookPage({
      ...tokens,
      pageId: "mock_page_roastery",
      userProfile: {},
    });
    expect(account.displayName).toBe("Harbour Bean Roastery");
    expect(await social.listFacebookAccounts({ profileId: "prof1" })).toEqual([
      { accountId: account.accountId, pageId: "mock_page_roastery", name: "Harbour Bean Roastery" },
    ]);
    const health = await social.getAccountsHealth({ profileId: "prof1" });
    expect(health.accounts.map((a) => [a.accountId, a.platform])).toEqual([
      [account.accountId, "facebook"],
    ]);
  });

  it("refuses an unknown token or Page", async () => {
    const social = new MockSocialProvider();
    await expect(
      social.listFacebookPages({ profileId: "p", tempToken: "x", connectToken: "c" }),
    ).rejects.toThrow(/401/);
    await expect(
      social.selectFacebookPage({
        profileId: "p",
        pageId: "nope",
        tempToken: "mock_fb_temp_1",
        connectToken: "c",
        userProfile: {},
      }),
    ).rejects.toThrow(/400/);
  });
});

describe("demo contacts", () => {
  it("a demo business starts with its Inbox people; other businesses start empty", async () => {
    const p = new MockSocialProvider();
    const demo = await p.listContacts({ profileId: "demo_profile_harbour_bean" });
    expect(demo.total).toBe(8);
    expect(demo.contacts.map((c) => c.name)).toContain("Liza Tan");
    expect(
      (await p.listContacts({ profileId: "demo_profile_harbour_bean", tag: "events" })).total,
    ).toBe(2);
    expect((await p.listContacts({ profileId: "mock_profile_x" })).total).toBe(0);
  });
});

describe("comment automation dry run (Teach redesign part 2, decision 16)", () => {
  it("says whether a sample comment would fire; paused answers 'paused'; nothing is sent", async () => {
    const social = new MockSocialProvider();
    const { id } = await social.createCommentAutomation({
      profileId: "p",
      isActive: false,
      automation: {
        name: "Send the booking link: comment BOOK",
        accountId: "mock_facebook_1",
        keywords: ["BOOK"],
        matchMode: "word",
        dmMessage: "Here's where to book: x.com/book",
        once: true,
      },
    });
    const [a] = await social.listCommentAutomations({ profileId: "p" });
    expect(a!.platform).toBe("facebook");
    expect(await social.testCommentAutomation({ id, text: "Book pls!" })).toEqual({
      wouldRun: false,
      reason: "paused",
      matched: ["BOOK"],
      steps: 1,
    });
    expect((await social.testCommentAutomation({ id, text: "booking?" })).reason).toBe(
      "keyword_miss",
    );
    await social.updateCommentAutomation({ id, isActive: true });
    expect((await social.testCommentAutomation({ id, text: "I want to book" })).wouldRun).toBe(
      true,
    );
    expect(social.sends).toHaveLength(0);
    await expect(social.testCommentAutomation({ id: "nope", text: "x" })).rejects.toThrow();
  });
});
