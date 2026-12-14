import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { makeSignInHandoff, peekSignInHandoff, redeemSignInHandoff } =
  await import("@/features/tenants/sign-in-handoff-server");
const { accountArrived, recordReturnVia } = await import("@/features/accounts/connect-back-store");
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// Back from Instagram on a phone (approved 14 Dec): the return's one-time sign-in against the
// real tables. Made with purpose connect_back for 15 minutes; only its own purpose redeems it;
// read without using it; "account arrived" follows the connect try; how they got back is saved.
const db = serviceClient();
let userId: string;
let tenantId: string;

beforeAll(async () => {
  const { data } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  userId = data.user!.id;
  const { data: rows } = await db.rpc("create_owner_tenant", {
    p_user_id: userId,
    p_name: "Connect Back Test",
  });
  tenantId = rows![0].tenant_id;
});

afterAll(async () => {
  await db.from("connect_attempts").delete().eq("tenant_id", tenantId);
  await db.from("sign_in_handoffs").delete().eq("user_id", userId);
  await db.from("tenants").delete().eq("id", tenantId);
  await db.auth.admin.deleteUser(userId);
});

describe("the connect's one-time sign-in", () => {
  it("lasts 15 minutes and only the return's route can use it", async () => {
    const now = new Date();
    const made = await makeSignInHandoff(db, {
      userId,
      organizationId: null,
      platform: "instagram",
      now,
      purpose: "connect_back",
      ttlMs: 15 * 60_000,
    });
    expect(made.ok).toBe(true);
    const token = made.ok ? made.token : "";

    const { data: row } = await db
      .from("sign_in_handoffs")
      .select("purpose, expires_at")
      .eq("user_id", userId)
      .single();
    expect(row!.purpose).toBe("connect_back");
    expect(Date.parse(row!.expires_at) - now.getTime()).toBe(15 * 60_000);

    // The in-app card's route (purpose switch) can't use it.
    expect(await redeemSignInHandoff(db, token, new Date())).toBeNull();
    // Read without using it, then used once.
    expect((await peekSignInHandoff(db, token, new Date(), "connect_back"))?.userId).toBe(userId);
    expect((await redeemSignInHandoff(db, token, new Date(), "connect_back"))?.userId).toBe(userId);
    expect(await redeemSignInHandoff(db, token, new Date(), "connect_back")).toBeNull();
    expect(await peekSignInHandoff(db, token, new Date(), "connect_back")).toBeNull();
  });

  it("connect taps don't use up the in-app card's links", async () => {
    for (let i = 0; i < 6; i++) {
      await makeSignInHandoff(db, {
        userId,
        organizationId: null,
        platform: "instagram",
        now: new Date(),
        purpose: "connect_back",
      });
    }
    const card = await makeSignInHandoff(db, {
      userId,
      organizationId: null,
      platform: "instagram",
      now: new Date(),
    });
    expect(card.ok).toBe(true);
  });
});

describe("the connect try", () => {
  it("the account has arrived only once the try is connected; how they got back is saved", async () => {
    const since = new Date().toISOString();
    const { data: attempt } = await db
      .from("connect_attempts")
      .insert({ tenant_id: tenantId, user_id: userId, platform: "instagram" })
      .select("id")
      .single();
    expect(await accountArrived(db, { userId, platform: "instagram", since })).toBe(false);
    await db.from("connect_attempts").update({ outcome: "connected" }).eq("id", attempt!.id);
    expect(await accountArrived(db, { userId, platform: "instagram", since })).toBe(true);

    await recordReturnVia(db, { userId, platform: "instagram", via: "signed_out" });
    await recordReturnVia(db, { userId, platform: "instagram", via: "signed_in_here" });
    // The first real answer stays.
    await recordReturnVia(db, { userId, platform: "instagram", via: "same_browser" });
    const { data } = await db
      .from("connect_attempts")
      .select("return_via")
      .eq("id", attempt!.id)
      .single();
    expect(data!.return_via).toBe("signed_in_here");
  });
});
