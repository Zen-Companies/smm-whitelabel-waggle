import { describe, expect, it, vi } from "vitest";
import { MockSocialProvider } from "@/lib/social/mock";
import { SocialProviderError } from "@/lib/social/types";
import {
  importRowTags,
  importTag,
  NOT_SUBSCRIBED_TAG,
  settledTags,
  settleImportConsent,
  unsubscribeNotSubscribedTagged,
  updateEach,
  visibleTags,
} from "./import-consent";

const PROFILE = "profile_consent";
const noWait = async () => {};

async function importInto(social: MockSocialProvider, consent: boolean, tag: string, n = 3) {
  await social.importContacts({
    profileId: PROFILE,
    rows: Array.from({ length: n }, (_, i) => ({
      name: `Person ${i + 1}`,
      tags: importRowTags({ rowTags: ["regular"], extraTags: ["fair"], consent, importTag: tag }),
    })),
  });
}

async function imported(social: MockSocialProvider) {
  const { contacts } = await social.listContacts({ profileId: PROFILE, search: "Person" });
  return contacts;
}

describe("importTag", () => {
  it("is a per-import tag with the time and a random suffix", () => {
    expect(importTag(new Date("2026-12-11T09:30:00Z"), () => 0.5)).toBe(
      "waggle-import-20261211t0930-i000",
    );
  });
});

describe("importRowTags", () => {
  it("adds not-subscribed only without the tick, and always the import's tag", () => {
    expect(importRowTags({ rowTags: ["a"], extraTags: ["a", "b"], consent: false, importTag: "t" })).toEqual(
      ["a", "b", NOT_SUBSCRIBED_TAG, "t"],
    );
    expect(importRowTags({ rowTags: ["a"], extraTags: [], consent: true, importTag: "t" })).toEqual(["a", "t"]);
  });
});

describe("settledTags", () => {
  it("drops the import tag and keeps not-subscribed exactly when unticked", () => {
    expect(settledTags(["a", NOT_SUBSCRIBED_TAG, "t"], "t", true)).toEqual(["a"]);
    expect(settledTags(["a", "t"], "t", false)).toEqual(["a", NOT_SUBSCRIBED_TAG]);
    expect(settledTags(["a", NOT_SUBSCRIBED_TAG, "t"], "t", false)).toEqual(["a", NOT_SUBSCRIBED_TAG]);
  });
});

describe("settleImportConsent", () => {
  it("unticked: every imported contact ends unsubscribed, tagged not-subscribed", async () => {
    const social = new MockSocialProvider();
    await importInto(social, false, "imp-1");
    // Zernio's bulk import leaves them subscribed (the bug).
    expect((await imported(social)).every((c) => c.subscribed)).toBe(true);
    const result = await settleImportConsent(social, {
      profileId: PROFILE,
      importTag: "imp-1",
      subscribed: false,
      sleep: noWait,
    });
    expect(result).toEqual({ found: 3, updated: 3, failed: 0 });
    for (const c of await imported(social)) {
      expect(c.subscribed).toBe(false);
      expect(c.tags).toEqual(["regular", "fair", NOT_SUBSCRIBED_TAG]);
    }
  });

  it("ticked: every imported contact ends subscribed, without the import tag", async () => {
    const social = new MockSocialProvider();
    await importInto(social, true, "imp-2");
    for (const c of await imported(social)) await social.updateContact({ id: c.id, subscribed: false });
    const result = await settleImportConsent(social, {
      profileId: PROFILE,
      importTag: "imp-2",
      subscribed: true,
      sleep: noWait,
    });
    expect(result.updated).toBe(3);
    for (const c of await imported(social)) {
      expect(c.subscribed).toBe(true);
      expect(c.tags).toEqual(["regular", "fair"]);
    }
  });

  it("only touches the contacts of that import", async () => {
    const social = new MockSocialProvider();
    await importInto(social, true, "imp-a", 2);
    await importInto(social, false, "imp-b", 2);
    await settleImportConsent(social, { profileId: PROFILE, importTag: "imp-b", subscribed: false, sleep: noWait });
    const all = await imported(social);
    expect(all.filter((c) => c.tags.includes("imp-a")).every((c) => c.subscribed)).toBe(true);
    expect(all.filter((c) => c.tags.includes(NOT_SUBSCRIBED_TAG)).every((c) => !c.subscribed)).toBe(true);
  });

  it("pages through a full import of 1,000", async () => {
    const social = new MockSocialProvider();
    await importInto(social, false, "imp-big", 1000);
    const result = await settleImportConsent(social, {
      profileId: PROFILE,
      importTag: "imp-big",
      subscribed: false,
      sleep: noWait,
    });
    expect(result).toEqual({ found: 1000, updated: 1000, failed: 0 });
  });
});

describe("updateEach", () => {
  const contacts = [1, 2, 3].map((n) => ({
    id: `c${n}`,
    name: "",
    email: null,
    tags: [],
    subscribed: true,
    platform: null,
    identifier: null,
    lastMessageAt: null,
  }));

  it("waits out a 429 and tries again; other errors count as failed", async () => {
    const sleep = vi.fn(noWait);
    let limited = false;
    const update = vi.fn(async (c: { id: string }) => {
      if (c.id === "c1" && !limited) {
        limited = true;
        throw new SocialProviderError("429", { status: 429, ambiguous: false, retryAfterSeconds: 2 });
      }
      if (c.id === "c3") throw new SocialProviderError("500", { status: 500, ambiguous: true });
    });
    expect(await updateEach(contacts, update, { sleep })).toEqual({ updated: 2, failed: 1 });
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it("starts none past the deadline", async () => {
    const update = vi.fn(noWait);
    expect(await updateEach(contacts, update, { deadline: 0, now: () => 1 })).toEqual({ updated: 0, failed: 3 });
    expect(update).not.toHaveBeenCalled();
  });
});

describe("unsubscribeNotSubscribedTagged (cleanup)", () => {
  it("dry run counts; apply sets isSubscribed false and is safe to rerun", async () => {
    const social = new MockSocialProvider();
    await importInto(social, false, "old-import");
    expect(await unsubscribeNotSubscribedTagged(social, { profileId: PROFILE, apply: false })).toEqual({
      found: 3,
      updated: 0,
      failed: 0,
    });
    expect((await imported(social)).every((c) => c.subscribed)).toBe(true);
    expect(await unsubscribeNotSubscribedTagged(social, { profileId: PROFILE, apply: true, sleep: noWait })).toEqual({
      found: 3,
      updated: 3,
      failed: 0,
    });
    expect((await imported(social)).every((c) => !c.subscribed)).toBe(true);
    expect(await unsubscribeNotSubscribedTagged(social, { profileId: PROFILE, apply: true })).toEqual({
      found: 0,
      updated: 0,
      failed: 0,
    });
  });
});

describe("visibleTags", () => {
  it("leaves out not-subscribed and an import's own tag", () => {
    expect(
      visibleTags(["qa-test", "vip", "not-subscribed", "waggle-import-20261211t1335-9s1q"]),
    ).toEqual({ shown: ["qa-test", "vip"], more: 0 });
  });
  it("shows three and counts the rest", () => {
    expect(visibleTags(["a", "b", "c", "d", "e"])).toEqual({ shown: ["a", "b", "c"], more: 2 });
  });
});
