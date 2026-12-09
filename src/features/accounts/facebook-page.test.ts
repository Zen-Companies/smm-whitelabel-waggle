import { describe, expect, it } from "vitest";
import {
  facebookReturnHref,
  markTaken,
  normalReturnHref,
  pageInitials,
  pageSubline,
  parseReturnContext,
  parseSelectPageReturn,
  passThroughHref,
  PICK_WINDOW_MS,
  pickDecision,
  pickedHref,
  pickErrorHref,
  traceOf,
  usesOwnPicker,
  validPick,
  type PickCookie,
  type PickerPage,
} from "./facebook-page";
import { seal, unseal } from "./facebook-page-seal";

const page = (id: string, name = id, takenBy: string | null = null): PickerPage => ({
  id,
  name,
  username: null,
  category: null,
  takenBy,
});

describe("return addresses", () => {
  it("only Facebook uses Waggle's own picker", () => {
    expect(usesOwnPicker("facebook")).toBe(true);
    expect(usesOwnPicker("instagram")).toBe(false);
  });

  it("round-trips the context through the return address", () => {
    const href = facebookReturnHref({
      via: "here",
      origin: "/settings/accounts",
      firstAccount: true,
    });
    expect(href).toBe("/connect/facebook/return?via=here&back=%2Fsettings%2Faccounts&first=1");
    const ctx = parseReturnContext(new URL(href, "https://x.test").searchParams);
    expect(ctx).toEqual({ via: "here", origin: "/settings/accounts", firstAccount: true });
  });

  it("refuses an origin off the allowlist", () => {
    const ctx = parseReturnContext(new URLSearchParams("back=https://evil.com&via=tab"));
    expect(ctx).toEqual({ via: "tab", origin: "/settings/accounts", firstAccount: false });
  });

  it("goes on to today's return address", () => {
    expect(
      normalReturnHref({ via: "here", origin: "/settings/accounts", firstAccount: false }),
    ).toBe("/settings/accounts?connecting=facebook");
    expect(normalReturnHref({ via: "here", origin: "/connect", firstAccount: true })).toBe(
      "/setup?connecting=facebook",
    );
    expect(normalReturnHref({ via: "tab", origin: "/today", firstAccount: false })).toBe(
      "/connect/done?platform=facebook&back=%2Ftoday",
    );
    expect(normalReturnHref({ via: "tab", origin: "/today", firstAccount: true })).toBe(
      "/connect/done?platform=facebook&back=%2Fsetup%3Fconnecting%3Dfacebook",
    );
  });

  it("passes a return with nothing to pick through unchanged, without our params", () => {
    const params = new URLSearchParams(
      "via=here&back=%2Fsettings%2Faccounts&error=no_facebook_pages&error_reason=no_pages_granted&platform=facebook",
    );
    expect(passThroughHref(parseReturnContext(params), params)).toBe(
      "/settings/accounts?connecting=facebook&error=no_facebook_pages&error_reason=no_pages_granted&platform=facebook",
    );
    const ok = new URLSearchParams("via=here&first=1&connected=facebook&accountId=a1&profileId=p1");
    expect(passThroughHref(parseReturnContext(ok), ok)).toBe(
      "/setup?connecting=facebook&connected=facebook&accountId=a1&profileId=p1",
    );
  });

  it("after the pick, the params Zernio sends on a success", () => {
    const ctx = { via: "here" as const, origin: "/settings/accounts", firstAccount: false };
    expect(
      pickedHref(ctx, { accountId: "acc1", username: "harbourbeancafe", profileId: "p1" }),
    ).toBe(
      "/settings/accounts?connecting=facebook&connected=facebook&accountId=acc1&username=harbourbeancafe&profileId=p1",
    );
    expect(pickErrorHref(ctx, "no_facebook_pages")).toBe(
      "/settings/accounts?connecting=facebook&error=no_facebook_pages&platform=facebook",
    );
  });

  it("carries Zernio's request_id and stage to the final redirect (8 Dec)", () => {
    const ctx = { via: "here" as const, origin: "/settings/accounts", firstAccount: false };
    const trace = traceOf(new URLSearchParams("request_id=req_123&stage=select_page&step=x"));
    expect(trace).toEqual({ requestId: "req_123", stage: "select_page" });
    expect(pickedHref(ctx, { accountId: "a1", username: null, profileId: "p1" }, trace)).toBe(
      "/settings/accounts?connecting=facebook&connected=facebook&accountId=a1&profileId=p1&request_id=req_123&stage=select_page",
    );
    expect(pickErrorHref(ctx, "no_facebook_pages", trace)).toBe(
      "/settings/accounts?connecting=facebook&error=no_facebook_pages&platform=facebook&request_id=req_123&stage=select_page",
    );
    // Odd values are left out, and none sent means none added.
    expect(traceOf(new URLSearchParams("request_id=a%20b&stage=" + "s".repeat(41)))).toEqual({
      requestId: null,
      stage: null,
    });
    expect(pickErrorHref(ctx, "x", traceOf(new URLSearchParams()))).toBe(
      "/settings/accounts?connecting=facebook&error=x&platform=facebook",
    );
  });
});

describe("parseSelectPageReturn", () => {
  const profile = { id: "u1", name: "Sam Reyes", profilePicture: "https://x.test/a.jpg?s=1&t=2" };
  const wire = () => {
    // Zernio percent-encodes the JSON once before setting it, so it is twice on the wire.
    const url = new URL("https://app.test/connect/facebook/return?via=here");
    url.searchParams.set("step", "select_page");
    url.searchParams.set("profileId", "p1");
    url.searchParams.set("tempToken", "EAAB-token");
    url.searchParams.set("userProfile", encodeURIComponent(JSON.stringify(profile)));
    url.searchParams.set("connect_token", "ct1");
    return url;
  };

  it("reads the double-encoded userProfile", () => {
    const url = wire();
    expect(url.search).toContain("userProfile=%257B"); // "{" encoded twice
    expect(parseSelectPageReturn(new URL(url.toString()).searchParams)).toEqual({
      profileId: "p1",
      tempToken: "EAAB-token",
      connectToken: "ct1",
      userProfile: profile,
    });
  });

  it("refuses a return missing a token or with a broken profile", () => {
    const noToken = wire();
    noToken.searchParams.delete("connect_token");
    expect(parseSelectPageReturn(noToken.searchParams)).toBeNull();
    const broken = wire();
    broken.searchParams.set("userProfile", "%7Bnot json");
    expect(parseSelectPageReturn(broken.searchParams)).toBeNull();
    const step = wire();
    step.searchParams.set("step", "select_account");
    expect(parseSelectPageReturn(step.searchParams)).toBeNull();
  });
});

describe("markTaken", () => {
  const pages = [
    { id: "p1", name: "Harbour Bean Café", username: "harbourbeancafe", category: "Coffee shop" },
    { id: "p2", name: "Harbour Bean Roastery", username: null, category: null },
    { id: "p3", name: "Sam Reyes Photography", username: null, category: "Personal blog" },
  ];

  it("greys a Page on another business, by Page id", () => {
    const out = markTaken(pages, [
      { name: "Harbour Bean Roastery", pageIds: ["p2"], pageNamesWithoutId: [] },
    ]);
    expect(out.map((p) => p.takenBy)).toEqual([null, "Harbour Bean Roastery", null]);
  });

  it("matches by name only for an account without a Page id", () => {
    const out = markTaken(pages, [
      { name: "Studio", pageIds: [], pageNamesWithoutId: ["sam reyes photography "] },
    ]);
    expect(out.map((p) => p.takenBy)).toEqual([null, null, "Studio"]);
  });
});

describe("pickDecision", () => {
  it("no Page: today's no-Page path", () => {
    expect(pickDecision([])).toEqual({ kind: "none" });
  });

  it("one Page, not taken: connect it straight away", () => {
    expect(pickDecision([page("a")])).toEqual({ kind: "auto", pageId: "a" });
  });

  it("one Page, taken: the picker, nothing to pick", () => {
    expect(pickDecision([page("a", "A", "Other")])).toEqual({ kind: "choose", preselected: null });
  });

  it("several Pages: nothing preselected", () => {
    expect(pickDecision([page("a"), page("b")])).toEqual({ kind: "choose", preselected: null });
  });

  it("several Pages, only one pickable: that one preselected", () => {
    expect(pickDecision([page("a", "A", "Other"), page("b")])).toEqual({
      kind: "choose",
      preselected: "b",
    });
  });
});

describe("the picker's cookie", () => {
  const now = 1_800_000_000_000;
  const pick: PickCookie = {
    v: 1,
    tenantId: "t1",
    profileId: "p1",
    tempToken: "EAAB-token",
    connectToken: "ct1",
    userProfile: { id: "u1", name: "Sam" },
    via: "here",
    origin: "/settings/accounts",
    firstAccount: false,
    createdAt: now,
  };

  it("seals and opens, and the token isn't readable", () => {
    const sealed = seal(pick, "secret-a");
    expect(sealed).not.toContain("EAAB");
    expect(Buffer.from(sealed, "base64url").toString("utf8")).not.toContain("EAAB");
    expect(validPick(unseal(sealed, "secret-a"), "t1", now + 1000)).toEqual(pick);
  });

  it("refuses another key, a changed cookie, another brand, and after 10 minutes", () => {
    const sealed = seal(pick, "secret-a");
    expect(unseal(sealed, "secret-b")).toBeNull();
    const flipped = Buffer.from(sealed, "base64url");
    flipped[flipped.length - 1] ^= 1;
    expect(unseal(flipped.toString("base64url"), "secret-a")).toBeNull();
    expect(unseal("", "secret-a")).toBeNull();
    expect(validPick(pick, "t2", now)).toBeNull();
    expect(validPick(pick, "t1", now + PICK_WINDOW_MS + 1)).toBeNull();
    expect(validPick({ ...pick, origin: "https://evil.com" }, "t1", now)).toBeNull();
    expect(validPick({ ...pick, tempToken: "" }, "t1", now)).toBeNull();
  });
});

describe("Page rows", () => {
  it("initials and the second line", () => {
    expect(pageInitials("Harbour Bean Café")).toBe("HB");
    expect(pageInitials("Sam Reyes Photography")).toBe("SR");
    expect(pageInitials("!!!")).toBe("?");
    expect(pageSubline({ username: "harbourbeancafe", category: "Coffee shop" })).toBe(
      "@harbourbeancafe · Coffee shop",
    );
    expect(pageSubline({ username: null, category: "Personal blog" })).toBe("Personal blog");
  });
});
