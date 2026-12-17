import { afterAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
const { queueConnectNudges } = await import("@/features/accounts/connect-nudge-store");
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// connect_nudge (board "Connect friction", approved 15 Dec) against the real tables: one HighLevel
// event per new owner who left without connecting, once; never for someone connected, too new,
// too old, or who only joined a team.
const db = serviceClient();
const now = new Date();
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
const users: string[] = [];
const orgs: string[] = [];

async function owner(signedUpMinutesAgo: number) {
  const { data } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  const userId = data.user!.id;
  users.push(userId);
  const { data: org } = await db.rpc("create_personal_org", { p_user: userId });
  const orgId = org as unknown as string;
  orgs.push(orgId);
  await db.from("crm_events").insert({
    user_id: userId,
    organization_id: orgId,
    event: "signed_up",
    details: {},
    dedupe_key: `signed_up:${userId}`,
    created_at: ago(signedUpMinutesAgo),
  });
  return { userId, orgId };
}

const nudges = async (userId: string) =>
  (await db.from("crm_events").select("details").eq("event", "connect_nudge").eq("user_id", userId))
    .data ?? [];

afterAll(async () => {
  await db.from("crm_events").delete().in("user_id", users);
  await db.from("organization_invites").delete().in("accepted_by", users);
  for (const id of orgs) await db.from("organizations").delete().eq("id", id);
  for (const id of users) await db.auth.admin.deleteUser(id);
});

describe("queueConnectNudges", () => {
  it("nudges an owner who never tried after an hour, once", async () => {
    const a = await owner(120);
    await queueConnectNudges(db, now);
    await queueConnectNudges(db, now);
    const rows = await nudges(a.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.details).toMatchObject({ nudge_reason: "never_tried", connect_platform: "" });
  });

  it("leaves out an owner HighLevel already heard about 5 minutes into their sign-in (18 Dec)", async () => {
    const told = await owner(120);
    const failed = await owner(120);
    await db.from("crm_events").insert([
      {
        user_id: told.userId,
        event: "connect_failed",
        details: { connect_error: "abandoned", early: true },
        dedupe_key: `connect_early:${randomUUID()}`,
      },
      {
        user_id: failed.userId,
        event: "connect_failed",
        details: { connect_error: "oauth_denied" },
        dedupe_key: `connect_failed:${randomUUID()}`,
      },
    ]);
    await queueConnectNudges(db, now);
    expect(await nudges(told.userId)).toHaveLength(0);
    expect(await nudges(failed.userId)).toHaveLength(1);
  });

  it("leaves out someone too new, too old, connected, or who only joined a team", async () => {
    const fresh = await owner(10);
    const old = await owner(3 * 24 * 60);
    const connected = await owner(120);
    const { data: t } = await db.rpc("create_brand_in_org", {
      p_org: connected.orgId,
      p_actor: connected.userId,
      p_name: "Connected Café",
    });
    await db.from("social_accounts").insert({
      tenant_id: t![0].tenant_id,
      zernio_account_id: `acc_${randomUUID().slice(0, 8)}`,
      platform: "instagram",
    });
    const joiner = await owner(120);
    await db.from("organization_invites").insert({
      organization_id: connected.orgId,
      email: `joiner-${randomUUID().slice(0, 8)}@example.com`,
      role: "member",
      token_hash: randomUUID(),
      accepted_at: now.toISOString(),
      accepted_by: joiner.userId,
    });

    // Invited from a link, signed up, not accepted yet (review fix, 15 Dec).
    const { data: invitedUser } = await anonClient().auth.signUp({
      email: uniqueEmail(),
      password: "password123",
    });
    const invitedId = invitedUser.user!.id;
    users.push(invitedId);
    const { data: invitedOrg } = await db.rpc("create_personal_org", { p_user: invitedId });
    orgs.push(invitedOrg as unknown as string);
    await db.from("crm_events").insert({
      user_id: invitedId,
      organization_id: invitedOrg as unknown as string,
      event: "signed_up",
      details: {},
      dedupe_key: `signed_up:${invitedId}`,
      created_at: ago(120),
    });
    await db.from("organization_invites").insert({
      organization_id: connected.orgId,
      email: invitedUser.user!.email!.toLowerCase(),
      role: "member",
      token_hash: randomUUID(),
    });

    await queueConnectNudges(db, now);
    for (const u of [fresh, old, connected, joiner]) expect(await nudges(u.userId)).toHaveLength(0);
    expect(await nudges(invitedId)).toHaveLength(0);
  });
});
