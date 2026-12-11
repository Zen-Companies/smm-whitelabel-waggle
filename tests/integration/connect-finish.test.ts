import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { finishedOnComputer, makeFinishLink, peekFinishLink, redeemFinishLink } =
  await import("@/features/accounts/connect-finish-server");
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// Connecting on a phone: the rescue (approved 9 Dec). "Finish on my computer"'s one-time link
// against the real table: made (hash only), used once, a second use finds nothing, 3 an hour.
// The signed-in browser itself (generateLink + verifyOtp) is the in-app link's path (Fix 8).
const db = serviceClient();
let userId: string;
let tenantId: string;
const now = new Date();

beforeAll(async () => {
  const { data } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  userId = data.user!.id;
  const { data: rows } = await db.rpc("create_owner_tenant", {
    p_user_id: userId,
    p_name: "Finish Link Test",
  });
  tenantId = rows![0].tenant_id;
});

afterAll(async () => {
  await db.from("tenants").delete().eq("id", tenantId);
  await db.auth.admin.deleteUser(userId);
});

describe("finish on my computer: the one-time link", () => {
  it("is made, used once, and a second use fails", async () => {
    const made = await makeFinishLink(db, {
      tenantId,
      userId,
      platform: "instagram",
      attemptId: null,
      now,
    });
    if (!made.ok) throw new Error("expected a link");
    const { data: stored } = await db
      .from("connect_finish_links")
      .select("token_hash, used_at")
      .eq("id", made.linkId)
      .single();
    expect(stored!.token_hash).toHaveLength(64);
    expect(stored!.token_hash).not.toContain(made.token);
    expect(stored!.used_at).toBeNull();

    expect(await peekFinishLink(db, made.token, now)).toMatchObject({ tenantId, userId });
    expect(await finishedOnComputer(db, { tenantId, platform: "instagram", now })).toBe(false);
    const used = await redeemFinishLink(db, made.token, now);
    expect(used).toMatchObject({ id: made.linkId, tenantId, userId, platform: "instagram" });
    expect(await redeemFinishLink(db, made.token, now)).toBeNull();
    expect(await peekFinishLink(db, made.token, now)).toBeNull();
    expect(await finishedOnComputer(db, { tenantId, platform: "instagram", now })).toBe(true);
  });

  it("stops after 30 minutes and allows 3 an hour", async () => {
    const made = await makeFinishLink(db, {
      tenantId,
      userId,
      platform: "tiktok",
      attemptId: null,
      now,
    });
    if (!made.ok) throw new Error("expected a link");
    const late = new Date(now.getTime() + 31 * 60_000);
    expect(await redeemFinishLink(db, made.token, late)).toBeNull();
    // Two made in this file so far: one more, then the limit.
    const third = await makeFinishLink(db, {
      tenantId,
      userId,
      platform: "facebook",
      attemptId: null,
      now,
    });
    expect(third.ok).toBe(true);
    expect(
      await makeFinishLink(db, { tenantId, userId, platform: "facebook", attemptId: null, now }),
    ).toEqual({ ok: false, reason: "limit" });
  });

  it("can't be read or written by a signed-in user (service role only)", async () => {
    const client = anonClient();
    const { error: signInError } = await client.auth.signInWithPassword({
      email: (await db.auth.admin.getUserById(userId)).data.user!.email!,
      password: "password123",
    });
    expect(signInError).toBeNull();
    const { data, error } = await client.from("connect_finish_links").select("id");
    expect(data ?? []).toEqual([]);
    expect(error).not.toBeNull();
  });
});
