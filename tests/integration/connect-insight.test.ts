import { afterAll, beforeAll, expect, it } from "vitest";
import {
  recordCameBack,
  recordConnectStart,
  recordOwnerReason,
  sweepAbandonedConnects,
} from "@/features/accounts/connect-trace-store";
import { clientDetails } from "@/features/accounts/connect-device";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// After the tap (8 Dec): the start's details, the come-back, the owner's reason and the stuck
// rule, against the real connect_attempts, audit_log and crm_events.
const db = serviceClient();
let tenantId: string;
let otherTenantId: string;
let userId: string;
let orgId: string | null;

const IG_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 334.0.4.32.98";
const HOUR = 60 * 60 * 1000;

beforeAll(async () => {
  const { data, error } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  if (error || !data.user) throw error ?? new Error("no user");
  userId = data.user.id;
  const { data: rows } = await db.rpc("create_owner_tenant", {
    p_user_id: userId,
    p_name: "Connect insight IT",
  });
  tenantId = rows![0].tenant_id;
  const { data: t } = await db
    .from("tenants")
    .select("organization_id")
    .eq("id", tenantId)
    .single();
  orgId = t?.organization_id ?? null;
  // Another business, of another owner: create_owner_tenant returns the existing business when
  // the same owner already has one, so a second login is needed for a different business.
  const { data: otherUser, error: otherError } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  if (otherError || !otherUser.user) throw otherError ?? new Error("no other user");
  const { data: other } = await db.rpc("create_owner_tenant", {
    p_user_id: otherUser.user.id,
    p_name: "Connect insight IT other",
  });
  otherTenantId = other![0].tenant_id;
  if (otherTenantId === tenantId) throw new Error("expected two different businesses");
});

afterAll(async () => {
  await db.from("crm_events").delete().eq("user_id", userId);
  await db.from("tenants").delete().in("id", [tenantId, otherTenantId]);
  await db.auth.admin.deleteUser(userId);
});

it("records the details, the come-back once, the reason once, and flags stuck to the CRM", async () => {
  const start1 = new Date(Date.now() - 3 * HOUR);
  const start2 = new Date(start1.getTime() + 10 * 60 * 1000);
  const details = {
    client: clientDetails(IG_IPHONE, { vw: 390, vh: 844, dpr: 3, lang: "en-US", cookies: true }),
    originScreen: "setup_connect",
    firstAccount: true,
    msOnScreen: 8200,
    welcomeScreen: true,
  };
  const id1 = await recordConnectStart(db, {
    tenantId,
    organizationId: orgId,
    userId,
    platform: "instagram",
    mode: "form",
    userAgent: IG_IPHONE,
    details,
    now: start1,
  });
  const id2 = await recordConnectStart(db, {
    tenantId,
    organizationId: orgId,
    userId,
    platform: "instagram",
    mode: "here",
    userAgent: IG_IPHONE,
    details,
    now: start2,
  });

  const { data: first } = await db.from("connect_attempts").select("*").eq("id", id1).single();
  expect(first).toMatchObject({
    origin_screen: "setup_connect",
    first_account: true,
    try_number: 0,
    ms_on_screen_before_tap: 8200,
    welcome_screen: true,
  });
  expect(first!.client).toMatchObject({ os: "iOS", in_app: "Instagram", viewport: { w: 390 } });
  const { data: second } = await db
    .from("connect_attempts")
    .select("try_number")
    .eq("id", id2)
    .single();
  expect(second!.try_number).toBe(1);

  // Came back 8 s after the second tap: once, on the latest try only.
  const back = await recordCameBack(db, {
    tenantId,
    userId,
    platform: "instagram",
    now: new Date(start2.getTime() + 8000),
  });
  expect(back).toEqual({ attemptId: id2, awayMs: 8000 });
  expect(
    await recordCameBack(db, {
      tenantId,
      userId,
      platform: "instagram",
      now: new Date(start2.getTime() + 9000),
    }),
  ).toBeNull();
  // Another business of the same owner has no try there.
  expect(
    await recordCameBack(db, {
      tenantId: otherTenantId,
      userId,
      platform: "instagram",
      now: new Date(start2.getTime() + 9000),
    }),
  ).toBeNull();

  // The reason: only on the business's own try, once; the note stays out of the audit row.
  const answer = { attemptId: id2, reason: "other" as const, note: "It asked for a code" };
  expect(await recordOwnerReason(db, { tenantId: otherTenantId, userId, answer })).toBe(false);
  expect(await recordOwnerReason(db, { tenantId, userId, answer })).toBe(true);
  expect(await recordOwnerReason(db, { tenantId, userId, answer })).toBe(false);
  const { data: reasoned } = await db
    .from("connect_attempts")
    .select("owner_reason, owner_note, came_back_at, away_ms, outcome")
    .eq("id", id2)
    .single();
  expect(reasoned).toMatchObject({
    owner_reason: "other",
    owner_note: "It asked for a code",
    away_ms: 8000,
    outcome: null,
  });
  const { data: audits } = await db
    .from("audit_log")
    .select("action, details")
    .eq("tenant_id", tenantId)
    .in("action", ["connect_reason_given", "account_connect_came_back"]);
  expect(audits!.map((a) => a.action).sort()).toEqual([
    "account_connect_came_back",
    "connect_reason_given",
  ]);
  expect(JSON.stringify(audits)).not.toContain("It asked for a code");

  // The sweep marks both abandoned; 2 unfinished tries in 7 days: stuck, told to the CRM once.
  await sweepAbandonedConnects(db, new Date());
  const { data: swept } = await db.from("connect_attempts").select("outcome").in("id", [id1, id2]);
  expect(swept!.map((r) => r.outcome)).toEqual(["abandoned", "abandoned"]);
  const { data: crm } = await db
    .from("crm_events")
    .select("details")
    .eq("user_id", userId)
    .eq("event", "connect_failed");
  const stuck = (crm ?? []).filter(
    (e) => (e.details as Record<string, unknown>).connect_error === "stuck",
  );
  expect(stuck).toHaveLength(1);
  expect(stuck[0]!.details).toMatchObject({ platform: "instagram", connect_tries: "2" });
  const { count } = await db
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("action", "account_connect_stuck");
  expect(count).toBeGreaterThanOrEqual(1);
});
