import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { parseConnectReturn } from "@/features/accounts/connect-trace";
import {
  alertUnfinishedConnects,
  recordConnectReturn,
  recordConnectStart,
  sweepAbandonedConnects,
} from "@/features/accounts/connect-trace-store";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// The 5-minute alert (18 Dec) against the real connect_attempts and crm_events: the CRM hears early,
// once, the try stays open, and a real answer that comes later still gets through.
const db = serviceClient();
const MIN = 60_000;
let tenantId: string;
let userId: string;
let orgId: string | null;

beforeAll(async () => {
  const { data, error } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  if (error || !data.user) throw error ?? new Error("no user");
  userId = data.user.id;
  const { data: rows } = await db.rpc("create_owner_tenant", {
    p_user_id: userId,
    p_name: "Connect early IT",
  });
  tenantId = rows![0].tenant_id;
  const { data: t } = await db
    .from("tenants")
    .select("organization_id")
    .eq("id", tenantId)
    .single();
  orgId = t?.organization_id ?? null;
});
beforeEach(async () => {
  await db.from("crm_events").delete().eq("user_id", userId);
  await db.from("connect_attempts").delete().eq("tenant_id", tenantId);
});
afterAll(async () => {
  await db.from("crm_events").delete().eq("user_id", userId);
  await db.from("tenants").delete().eq("id", tenantId);
  await db.auth.admin.deleteUser(userId);
});

const start = (minutesAgo: number, platform = "facebook") =>
  recordConnectStart(db, {
    tenantId,
    organizationId: orgId,
    userId,
    platform,
    mode: "standard",
    userAgent: null,
    now: new Date(Date.now() - minutesAgo * MIN),
  } as Parameters<typeof recordConnectStart>[1]);
const alert = (now = new Date()) => alertUnfinishedConnects(db, now, { tenantId });
const told = async () => {
  const { data } = await db
    .from("crm_events")
    .select("details")
    .eq("user_id", userId)
    .eq("event", "connect_failed")
    .order("created_at");
  return (data ?? []).map((e) => (e.details as Record<string, unknown>).connect_error);
};

it("tells the CRM after 5 minutes, once, and the try stays open", async () => {
  const id = await start(4);
  expect(await alert()).toBe(0);
  expect(await alert(new Date(Date.now() + 2 * MIN))).toBe(1);
  expect(await alert(new Date(Date.now() + 3 * MIN))).toBe(0);
  expect(await told()).toEqual(["abandoned"]);
  const { data } = await db.from("connect_attempts").select("outcome").eq("id", id).single();
  expect(data!.outcome).toBeNull();

  // Two hours later it's abandoned in our records, and the CRM hears nothing more.
  await sweepAbandonedConnects(db, new Date(Date.now() + 125 * MIN));
  const { data: after } = await db.from("connect_attempts").select("outcome").eq("id", id).single();
  expect(after!.outcome).toBe("abandoned");
  expect(await told()).toEqual(["abandoned"]);
});

it("an error that comes back after the alert is still recorded and sent", async () => {
  await start(8);
  expect(await alert()).toBe(1);
  const ret = parseConnectReturn({ platform: "facebook", error: "no_facebook_pages" })!;
  expect(await recordConnectReturn(db, { tenantId, userId, ret, userAgent: null })).toBe("failed");
  expect((await told()).sort()).toEqual(["abandoned", "no_facebook_pages"]);
});

it("says nothing about someone who is trying again, or already heard about an error", async () => {
  await start(12);
  await start(2, "instagram");
  expect(await alert()).toBe(0);

  await db.from("connect_attempts").delete().eq("tenant_id", tenantId);
  await start(20);
  const ret = parseConnectReturn({ platform: "facebook", error: "oauth_denied" })!;
  await recordConnectReturn(db, { tenantId, userId, ret, userAgent: null });
  await start(7);
  expect(await alert()).toBe(0);
  expect(await told()).toEqual(["oauth_denied"]);
});
