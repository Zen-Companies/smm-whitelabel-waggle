import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { syncFactChanges } from "@/features/automations/fact-sync-store";
import {
  automationsPaused,
  holdWhilePaused,
  loadHolds,
  setAutomationsPaused,
  syncAccountAutomations,
} from "@/features/automations/holds-store";
import { MockSocialProvider } from "@/lib/social/mock";
import { SocialProviderError, type CommentAutomationInput } from "@/lib/social/types";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// Teach Waggle → Automations, part 3 (decisions 11, 12, 13 of 10 Dec), against local Supabase
// with the mock Zernio: Pause automations remembers which were on; a disconnected account's
// automations stop and come back; Business info changes reach the automations that send them.
const db = serviceClient();
const social = new MockSocialProvider();
const userIds: string[] = [];
const tenantIds: string[] = [];
let tenantId: string;
let userId: string;
let profileId: string;
let igAccountId: string;
const IG = `mock_instagram_${randomUUID().slice(0, 8)}`;
const FB = `mock_facebook_${randomUUID().slice(0, 8)}`;

const make = async (over: Partial<CommentAutomationInput> & { on: boolean }) => {
  const { on, ...input } = over;
  return (
    await social.createCommentAutomation({
      profileId,
      isActive: on,
      automation: {
        name: "Booking link on BOOK",
        accountId: IG,
        keywords: ["BOOK"],
        matchMode: "word",
        dmMessage: "Here's where to book, {{first_name}}: samsstudio.com/book",
        button: { title: "Book a visit", url: "https://samsstudio.com/book" },
        once: true,
        ...input,
      },
    })
  ).id;
};
const get = async (id: string) =>
  (await social.listCommentAutomations({ profileId })).find((a) => a.id === id)!;

beforeAll(async () => {
  const { data } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  userId = data.user!.id;
  userIds.push(userId);
  const { data: rows } = await db.rpc("create_owner_tenant", {
    p_user_id: userId,
    p_name: "Sam's Studio",
  });
  tenantId = rows![0].tenant_id;
  tenantIds.push(tenantId);
  profileId = `prof_${randomUUID().slice(0, 8)}`;
  await db.from("tenants").update({ zernio_profile_id: profileId }).eq("id", tenantId);
  const { data: accounts } = await db
    .from("social_accounts")
    .insert([
      { tenant_id: tenantId, zernio_account_id: IG, platform: "instagram" },
      { tenant_id: tenantId, zernio_account_id: FB, platform: "facebook" },
    ])
    .select("id, zernio_account_id");
  igAccountId = accounts!.find((a) => a.zernio_account_id === IG)!.id;
});

afterAll(async () => {
  for (const id of tenantIds) await db.from("tenants").delete().eq("id", id);
  for (const id of userIds) await db.auth.admin.deleteUser(id);
});

describe("Pause automations (decision 11)", () => {
  it("switches off the ones on, and back on only those", async () => {
    const on = await make({ on: true });
    const off = await make({ on: false, keywords: ["MENU"], name: "Menu on MENU" });
    await setAutomationsPaused(
      { db, social },
      { tenantId, profileId, paused: true, actor: userId },
    );
    expect((await get(on)).isActive).toBe(false);
    const { data: t } = await db
      .from("tenants")
      .select("automations_paused")
      .eq("id", tenantId)
      .single();
    expect(t!.automations_paused).toBe(true);
    expect((await loadHolds(db, tenantId)).map((h) => h.automationId)).toEqual([on]);

    await setAutomationsPaused(
      { db, social },
      { tenantId, profileId, paused: false, actor: userId },
    );
    expect((await get(on)).isActive).toBe(true);
    expect((await get(off)).isActive).toBe(false);
    expect(await loadHolds(db, tenantId)).toEqual([]);
    const { data: audit } = await db
      .from("audit_log")
      .select("action")
      .eq("tenant_id", tenantId)
      .in("action", ["automations_paused", "automations_resumed"]);
    expect(audit!.map((a) => a.action).sort()).toEqual([
      "automations_paused",
      "automations_resumed",
    ]);
    await social.deleteCommentAutomation({ id: on });
    await social.deleteCommentAutomation({ id: off });
  });
});

describe("When Zernio refuses a switch (staging QA, 10 Dec)", () => {
  const refuseOnce = () =>
    vi.spyOn(social, "updateCommentAutomation").mockRejectedValueOnce(
      new SocialProviderError("Zernio updateCommentAutomation failed (503)", {
        status: 503,
        ambiguous: true,
      }),
    );
  const pausedFlag = async () =>
    (await db.from("tenants").select("automations_paused").eq("id", tenantId).single()).data!
      .automations_paused;

  it("a pause Zernio refused isn't saved, and trying again finishes it", async () => {
    const a = await make({ on: true });
    const b = await make({ on: true, keywords: ["MENU"], name: "Menu on MENU" });
    refuseOnce();
    await expect(
      setAutomationsPaused({ db, social }, { tenantId, profileId, paused: true, actor: userId }),
    ).rejects.toThrow();
    expect(await pausedFlag()).toBe(false);
    vi.restoreAllMocks();
    await setAutomationsPaused(
      { db, social },
      { tenantId, profileId, paused: true, actor: userId },
    );
    expect(await pausedFlag()).toBe(true);
    expect((await get(a)).isActive).toBe(false);
    expect((await get(b)).isActive).toBe(false);

    // Turning back on: one refused keeps its hold (not off for good), and the next try brings it.
    refuseOnce();
    await expect(
      setAutomationsPaused({ db, social }, { tenantId, profileId, paused: false, actor: userId }),
    ).rejects.toThrow();
    vi.restoreAllMocks();
    expect(await pausedFlag()).toBe(true);
    expect((await loadHolds(db, tenantId)).length).toBe(1);
    await setAutomationsPaused(
      { db, social },
      { tenantId, profileId, paused: false, actor: userId },
    );
    expect(await pausedFlag()).toBe(false);
    expect((await get(a)).isActive).toBe(true);
    expect((await get(b)).isActive).toBe(true);
    expect(await loadHolds(db, tenantId)).toEqual([]);
    await social.deleteCommentAutomation({ id: a });
    await social.deleteCommentAutomation({ id: b });
  });

  it("one deleted in Zernio loses its hold, and the rest come back on", async () => {
    const a = await make({ on: true });
    await setAutomationsPaused(
      { db, social },
      { tenantId, profileId, paused: true, actor: userId },
    );
    await social.deleteCommentAutomation({ id: a });
    await setAutomationsPaused(
      { db, social },
      { tenantId, profileId, paused: false, actor: userId },
    );
    expect(await pausedFlag()).toBe(false);
    expect(await loadHolds(db, tenantId)).toEqual([]);
  });
});

describe("Made or turned on while automations are paused (staging QA, 10 Dec)", () => {
  it("waits off with a paused hold, and comes on with the rest", async () => {
    await setAutomationsPaused(
      { db, social },
      { tenantId, profileId, paused: true, actor: userId },
    );
    expect(await automationsPaused(db, tenantId)).toBe(true);
    const later = await make({ on: false });
    await holdWhilePaused(db, { tenantId, item: { kind: "comment", id: later }, actor: userId });
    // Twice (a double tap) keeps one hold.
    await holdWhilePaused(db, { tenantId, item: { kind: "comment", id: later }, actor: userId });
    expect((await loadHolds(db, tenantId)).filter((h) => h.automationId === later)).toEqual([
      expect.objectContaining({ reason: "paused" }),
    ]);
    expect((await get(later)).isActive).toBe(false);
    await setAutomationsPaused(
      { db, social },
      { tenantId, profileId, paused: false, actor: userId },
    );
    expect((await get(later)).isActive).toBe(true);
    expect(await loadHolds(db, tenantId)).toEqual([]);
    await social.deleteCommentAutomation({ id: later });
  });
});

describe("A disconnected account (decision 12)", () => {
  const runUntil = async (done: () => Promise<boolean>) => {
    for (let i = 0; i < 10 && !(await done()); i += 1) {
      await syncAccountAutomations({ db, social: () => social });
    }
  };

  it("its automations stop and come back; another account's and a paused-by-owner one don't move", async () => {
    const ig = await make({ on: true });
    const fb = await make({ on: true, accountId: FB });
    const igOff = await make({ on: false, keywords: ["MENU"], name: "Menu on MENU" });

    await db.from("social_accounts").update({ status: "disconnected" }).eq("id", igAccountId);
    await runUntil(async () => !(await get(ig)).isActive);
    expect((await get(ig)).isActive).toBe(false);
    expect((await get(fb)).isActive).toBe(true);
    const holds = await loadHolds(db, tenantId);
    expect(holds).toEqual([
      expect.objectContaining({
        automationId: ig,
        reason: "disconnected",
        socialAccountId: igAccountId,
      }),
    ]);

    // Paused while it's away: back on only when both are lifted.
    await setAutomationsPaused(
      { db, social },
      { tenantId, profileId, paused: true, actor: userId },
    );
    expect((await get(fb)).isActive).toBe(false);
    await db.from("social_accounts").update({ status: "active" }).eq("id", igAccountId);
    await runUntil(async () => {
      const { data } = await db
        .from("social_accounts")
        .select("automations_held")
        .eq("id", igAccountId)
        .single();
      return data!.automations_held === false;
    });
    expect((await get(ig)).isActive).toBe(false);
    await setAutomationsPaused(
      { db, social },
      { tenantId, profileId, paused: false, actor: userId },
    );
    expect((await get(ig)).isActive).toBe(true);
    expect((await get(fb)).isActive).toBe(true);
    expect((await get(igOff)).isActive).toBe(false);
    for (const id of [ig, fb, igOff]) await social.deleteCommentAutomation({ id });
  });
});

describe("The account step's limits (staging QA, 10 Dec)", () => {
  it("an account Zernio refuses waits 15 minutes; out of time, it stops between switches", async () => {
    const a = await make({ on: true });
    await db.from("social_accounts").update({ status: "disconnected" }).eq("id", igAccountId);
    const refuse = vi.spyOn(social, "updateCommentAutomation").mockRejectedValue(
      new SocialProviderError("Zernio updateCommentAutomation failed (503)", {
        status: 503,
        ambiguous: true,
      }),
    );
    const now = new Date();
    await syncAccountAutomations({ db, social: () => social, now });
    const row = async () =>
      (
        await db
          .from("social_accounts")
          .select("automations_held, automations_sync_failed_at")
          .eq("id", igAccountId)
          .single()
      ).data!;
    expect((await row()).automations_held).toBe(false);
    expect((await row()).automations_sync_failed_at).not.toBeNull();
    // Within 15 minutes: not tried again.
    refuse.mockClear();
    await syncAccountAutomations({
      db,
      social: () => social,
      now: new Date(now.getTime() + 60_000),
    });
    expect(refuse).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    // Out of time: nothing switched, nothing marked done.
    await syncAccountAutomations({
      db,
      social: () => social,
      now: new Date(now.getTime() + 16 * 60_000),
      shouldContinue: (() => {
        let calls = 0;
        return () => (calls += 1) <= 1;
      })(),
    });
    expect((await row()).automations_held).toBe(false);
    expect((await get(a)).isActive).toBe(true);
    // Later, with time: done, and the failure forgotten.
    await syncAccountAutomations({
      db,
      social: () => social,
      now: new Date(now.getTime() + 16 * 60_000),
    });
    expect(await row()).toEqual({ automations_held: true, automations_sync_failed_at: null });
    expect((await get(a)).isActive).toBe(false);
    await db.from("social_accounts").update({ status: "active" }).eq("id", igAccountId);
    await syncAccountAutomations({ db, social: () => social });
    expect((await get(a)).isActive).toBe(true);
    await social.deleteCommentAutomation({ id: a });
  });
});

describe("Business info changes (decision 13)", () => {
  const before = { links: { booking: "samsstudio.com/book" }, menuPhoto: "https://s/m1.jpg" };
  const ctx = () => ({ tenantId, profileId, actor: userId });

  it("a changed link reaches every automation sending it; a hand-written one is left alone", async () => {
    const uses = await make({ on: true });
    const own = await make({
      on: true,
      keywords: ["HI"],
      name: "Hello on HI",
      dmMessage: "Hi! Call us on 0400 000 000",
      button: undefined,
    });
    const r = await syncFactChanges({ db, social }, ctx(), before, {
      ...before,
      links: { booking: "cal.com/sam" },
    });
    expect(r.updated).toBe(1);
    const a = await get(uses);
    expect(a.dmMessage).toBe("Here's where to book, {{first_name}}: cal.com/sam");
    expect(a.button?.url).toBe("https://cal.com/sam");
    expect((await get(own)).dmMessage).toBe("Hi! Call us on 0400 000 000");
    await social.deleteCommentAutomation({ id: uses });
    await social.deleteCommentAutomation({ id: own });
  });

  it("a removed fact switches them off (the card says why); back, they take it and go on", async () => {
    const photo = await make({
      on: true,
      keywords: ["MENU"],
      name: "Menu on MENU",
      dmMessage: "Here's our menu!",
      button: undefined,
      dmMedia: { type: "image", url: "https://s/m1.jpg" },
    });
    await syncFactChanges({ db, social }, ctx(), before, { ...before, menuPhoto: null });
    expect((await get(photo)).isActive).toBe(false);
    expect(await loadHolds(db, tenantId)).toEqual([
      expect.objectContaining({
        reason: "fact_removed",
        fact: "menu_photo",
        factValue: "https://s/m1.jpg",
      }),
    ]);

    await syncFactChanges(
      { db, social },
      ctx(),
      { ...before, menuPhoto: null },
      { ...before, menuPhoto: "https://s/m2.jpg" },
    );
    const back = await get(photo);
    expect(back.isActive).toBe(true);
    expect(back.dmMedia).toEqual({ type: "image", url: "https://s/m2.jpg" });
    expect(await loadHolds(db, tenantId)).toEqual([]);
    await social.deleteCommentAutomation({ id: photo });
  });

  it("a change Zernio refused is counted, so the old menu photo file isn't deleted", async () => {
    const photo = await make({
      on: true,
      keywords: ["MENU"],
      name: "Menu on MENU",
      dmMessage: "Here's our menu!",
      button: undefined,
      dmMedia: { type: "image", url: "https://s/m1.jpg" },
    });
    vi.spyOn(social, "updateCommentAutomation").mockRejectedValueOnce(
      new SocialProviderError("Zernio updateCommentAutomation failed (503)", {
        status: 503,
        ambiguous: true,
      }),
    );
    const r = await syncFactChanges({ db, social }, ctx(), before, {
      ...before,
      menuPhoto: "https://s/m2.jpg",
    });
    vi.restoreAllMocks();
    expect(r).toMatchObject({ updated: 0, failed: 1 });
    await social.deleteCommentAutomation({ id: photo });
  });
});
