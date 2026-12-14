import { describe, expect, it } from "vitest";
import { MockSocialProvider } from "@/lib/social/mock";
import type { ServiceClient } from "@/lib/supabase/service";
import { applyListingChange } from "./apply";

function fakeDb() {
  const audits: unknown[] = [];
  const db = {
    from: (table: string) => ({
      insert: async (row: unknown) => {
        if (table === "audit_log") audits.push(row);
        return { error: null };
      },
    }),
  } as unknown as ServiceClient;
  return { db, audits };
}

const account = { id: "sa_1", zernioAccountId: "acc_g", username: "Harbour Bean" };

describe("applyListingChange (T88)", () => {
  it("writes the change to Google and audits it in plain words", async () => {
    const social = new MockSocialProvider();
    const { db, audits } = fakeDb();
    const r = await applyListingChange(
      { db, social },
      {
        tenantId: "t1",
        account,
        actor: "u1",
        approved: ["Add a Book button to https://cal.example.com/hb"],
        change: { kind: "book_link", url: "https://cal.example.com/hb", type: "APPOINTMENT" },
      },
    );
    expect(r).toEqual({ ok: true, lines: ["Add a Book button to https://cal.example.com/hb"] });
    expect(await social.listGoogleBookLinks({ accountId: "acc_g" })).toHaveLength(1);
    expect(audits).toEqual([
      {
        tenant_id: "t1",
        item_id: null,
        action: "google_listing_changed",
        actor: "u1",
        details: {
          accountId: "sa_1",
          part: "book_link",
          changes: ["Add a Book button to https://cal.example.com/hb"],
        },
      },
    ]);
  });

  it("sends nothing and audits nothing when nothing would change", async () => {
    const social = new MockSocialProvider();
    const { db, audits } = fakeDb();
    const listing = await social.getGoogleListing({ accountId: "acc_g" });
    const r = await applyListingChange(
      { db, social },
      {
        tenantId: "t1",
        account,
        actor: "u1",
        approved: [],
        change: { kind: "hours", hours: listing.hours! },
      },
    );
    expect(r).toEqual({ ok: false, error: "nothing_to_change", problems: [] });
    expect(audits).toEqual([]);
  });

  it("checks again at send time: a problem stops the write", async () => {
    const social = new MockSocialProvider();
    const { db, audits } = fakeDb();
    const r = await applyListingChange(
      { db, social },
      {
        tenantId: "t1",
        account,
        actor: "u1",
        approved: [],
        change: { kind: "photo_remove", photoId: "gone" },
      },
    );
    expect(r.ok).toBe(false);
    expect(audits).toEqual([]);
  });

  it("sends nothing when the change no longer reads as the owner approved it (review fix)", async () => {
    const social = new MockSocialProvider();
    const { db, audits } = fakeDb();
    const r = await applyListingChange(
      { db, social },
      {
        tenantId: "t1",
        account,
        actor: "u1",
        approved: ["Add a Book button to https://old.example.com"],
        change: { kind: "book_link", url: "https://cal.example.com/hb", type: "APPOINTMENT" },
      },
    );
    expect(r).toMatchObject({ ok: false, error: "changed" });
    expect(await social.listGoogleBookLinks({ accountId: "acc_g" })).toHaveLength(0);
    expect(audits).toEqual([]);
  });

  it("a Book link list that fails to load stops the send instead of adding a second link", async () => {
    const social = new MockSocialProvider();
    social.listGoogleBookLinks = async () => {
      throw new Error("timeout");
    };
    const { db } = fakeDb();
    await expect(
      applyListingChange(
        { db, social },
        {
          tenantId: "t1",
          account,
          actor: "u1",
          approved: ["Add a Book button to https://cal.example.com/hb"],
          change: { kind: "book_link", url: "https://cal.example.com/hb", type: "APPOINTMENT" },
        },
      ),
    ).rejects.toThrow("timeout");
  });
});
