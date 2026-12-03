import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FUNNEL_IGNORED_ORG_IDS, loadOwnerFacts } from "@/features/funnel-watch/facts";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// Funnel drop-off alerts (4 Dec): the facts the watcher reads for each recent sign-up, from the
// real tables (journey_steps, connect_attempts, catch_ups, org_billing, crm_events, ...).
const db = serviceClient();
const since = new Date(Date.now() - 60_000);
const userIds: string[] = [];
const tenantIds: string[] = [];
const orgIds: string[] = [];
const ignoredOrgId = [...FUNNEL_IGNORED_ORG_IDS][0];
let createdIgnoredOrg = false;

async function signUp(email = uniqueEmail()): Promise<string> {
  const { data, error } = await anonClient().auth.signUp({ email, password: "password123" });
  if (error || !data.user) throw error ?? new Error("no user");
  userIds.push(data.user.id);
  return data.user.id;
}

async function signupDone(userId: string, at = new Date()) {
  const { error } = await db
    .from("journey_steps")
    .insert({ user_id: userId, step: "signup_done", at: at.toISOString() });
  if (error) throw error;
}

/** An owner with an organization and one business in it. */
async function ownerWithBusiness(
  name: string,
  opts: { email?: string; orgId?: string } = {},
): Promise<{ userId: string; orgId: string; tenantId: string }> {
  const userId = await signUp(opts.email);
  const { data: t } = await db.rpc("create_owner_tenant", { p_user_id: userId, p_name: name });
  const tenantId = t![0].tenant_id;
  tenantIds.push(tenantId);
  let orgId = opts.orgId;
  if (!orgId) {
    const { data: org, error } = await db
      .from("organizations")
      .insert({ name, created_by: userId })
      .select("id")
      .single();
    if (error) throw error;
    orgId = org.id;
    orgIds.push(orgId);
  }
  await db
    .from("organization_members")
    .upsert({ organization_id: orgId, user_id: userId, role: "owner" });
  await db.from("tenants").update({ organization_id: orgId }).eq("id", tenantId);
  await signupDone(userId);
  return { userId, orgId, tenantId };
}

const factsOf = async (userId: string) =>
  (await loadOwnerFacts(db, { since, missedSince: since })).find((f) => f.userId === userId);

let full: { userId: string; orgId: string; tenantId: string };

beforeAll(async () => {
  full = await ownerWithBusiness("Facts IT Bakery");
  const now = Date.now();
  const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  await db.from("connect_attempts").insert({
    tenant_id: full.tenantId,
    user_id: full.userId,
    platform: "instagram",
    started_at: at(1),
    outcome: "connected",
    outcome_at: at(2),
  });
  await db
    .from("catch_ups")
    .insert({ tenant_id: full.tenantId, stage: "done", finished_at: at(3) });
  await db
    .from("journey_steps")
    .insert({
      user_id: full.userId,
      step: "checkout_opened",
      at: at(4),
      organization_id: full.orgId,
    });
  await db.from("crm_events").insert({
    user_id: full.userId,
    event: "signed_up",
    dedupe_key: `signed_up:${full.userId}`,
    details: {
      utm: JSON.stringify({ utm_source: "meta", utm_campaign: "dec", utm_content: "reel-7" }),
    },
    status: "sent",
  });

  // The ignore list's organization may not exist in a fresh database.
  const { data: existing } = await db
    .from("organizations")
    .select("id")
    .eq("id", ignoredOrgId)
    .maybeSingle();
  if (!existing) {
    const { error } = await db
      .from("organizations")
      .insert({ id: ignoredOrgId, name: "Facts IT Ignored" });
    if (error) throw error;
    createdIgnoredOrg = true;
  }
});

afterAll(async () => {
  await db.from("crm_events").delete().in("user_id", userIds);
  await db.from("journey_steps").delete().in("user_id", userIds);
  await db.from("staff_members").delete().in("user_id", userIds);
  await db.from("organization_members").delete().in("user_id", userIds);
  await db.from("tenants").delete().in("id", tenantIds);
  await db.from("organizations").delete().in("id", orgIds);
  if (createdIgnoredOrg) await db.from("organizations").delete().eq("id", ignoredOrgId);
  for (const id of userIds) await db.auth.admin.deleteUser(id);
});

describe("loadOwnerFacts", () => {
  it("an owner who connected, scanned with 0 missed and opened checkout", async () => {
    const f = await factsOf(full.userId);
    expect(f).toMatchObject({
      organizationId: full.orgId,
      tenantId: full.tenantId,
      business: "Facts IT Bakery",
      missedCount: 0,
      source: { utmSource: "meta", utmCampaign: "dec", utmContent: "reel-7" },
      isInternal: false,
    });
    expect(f!.connectStartedAt).not.toBeNull();
    expect(f!.connectedAt).not.toBeNull();
    expect(f!.scanFinishedAt).not.toBeNull();
    expect(f!.checkoutOpenedAt).not.toBeNull();
  });

  it("missed messages are counted only for scans finished from `missedSince` on", async () => {
    const later = new Date(Date.now() + 60 * 60_000);
    const facts = await loadOwnerFacts(db, { since, missedSince: later });
    const f = facts.find((x) => x.userId === full.userId);
    expect(f!.scanFinishedAt).not.toBeNull();
    expect(f!.missedCount).toBeNull();
    // Without missedSince nothing is counted (Jason's summary doesn't need it).
    const plain = (await loadOwnerFacts(db, { since })).find((x) => x.userId === full.userId);
    expect(plain!.missedCount).toBeNull();
  });

  it("setup passed (the first connect) is not setup done: D4's facts from the real columns", async () => {
    const owner = await ownerWithBusiness("Facts IT Setup Shop");
    // setup_screen is checked (tenants_setup_screen_check): a real screen name.
    const passed = await db
      .from("tenants")
      .update({ setup_passed_at: new Date().toISOString(), setup_screen: "replies" })
      .eq("id", owner.tenantId);
    expect(passed.error).toBeNull();
    expect(await factsOf(owner.userId)).toMatchObject({
      setupPassed: true,
      setupDone: false,
      setupScreen: "replies",
    });

    const done = await db
      .from("tenants")
      .update({ setup_done_at: new Date().toISOString() })
      .eq("id", owner.tenantId);
    expect(done.error).toBeNull();
    expect(await factsOf(owner.userId)).toMatchObject({ setupPassed: true, setupDone: true });
  });

  it("a sign-up with no organization", async () => {
    const userId = await signUp();
    await signupDone(userId);
    expect(await factsOf(userId)).toMatchObject({
      organizationId: null,
      tenantId: null,
      business: null,
      missedCount: null,
      isInternal: false,
    });
  });

  it("marks test businesses, staff, company emails and the ignored organization internal", async () => {
    const isTest = await ownerWithBusiness("Facts IT Test Shop");
    await db.from("tenants").update({ is_test: true }).eq("id", isTest.tenantId);

    const staff = await ownerWithBusiness("Facts IT Staff Shop");
    await db.from("staff_members").insert({ user_id: staff.userId, role: "support" });

    const company = await ownerWithBusiness("Facts IT Company Shop", {
      email: `it-${crypto.randomUUID()}@zencompaniesinc.com`,
    });

    const ignored = await ownerWithBusiness("Facts IT Ignored Shop", { orgId: ignoredOrgId });

    const facts = await loadOwnerFacts(db, { since });
    for (const who of [isTest, staff, company, ignored]) {
      expect(facts.find((f) => f.userId === who.userId)?.isInternal).toBe(true);
    }
    expect(facts.find((f) => f.userId === ignored.userId)?.organizationId).toBe(ignoredOrgId);
  });

  it("leaves out a signup_done before `since`", async () => {
    const userId = await signUp();
    await signupDone(userId, new Date(since.getTime() - 60 * 60_000));
    expect(await factsOf(userId)).toBeUndefined();
  });
});
