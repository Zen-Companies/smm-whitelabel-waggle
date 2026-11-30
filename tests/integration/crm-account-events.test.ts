import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deliverCrmEvents } from "@/features/crm";
import { queueAccountDeleted, queueCrmEvent, queueForOwners } from "@/lib/crm";
import type { GhlClient, GhlContactInput } from "@/lib/ghl/client";
import { GhlError } from "@/lib/ghl/client";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// email_changed, cancel_undone, account_deleted (Walter, 30 Nov) against local Supabase, with a
// fake HighLevel that keeps contacts by id and refuses a second contact with the same email
// (rule 14: no real HighLevel).
const db = serviceClient();

const contacts = new Map<string, { email: string; fields: Record<string, string> }>();
const sent: { contactId: string; input: GhlContactInput }[] = [];
let nextId = 1;
const ghl: GhlClient = {
  async upsertContact(input) {
    let id = [...contacts].find(([, c]) => c.email === input.email)?.[0];
    if (!id) {
      id = `c${nextId++}`;
      contacts.set(id, { email: input.email, fields: {} });
    }
    Object.assign(contacts.get(id)!.fields, input.fields);
    sent.push({ contactId: id, input });
    return { contactId: id };
  },
  async addTags() {},
  async addNote() {},
  async contactFields() {
    return {};
  },
  async findContactId(email) {
    return [...contacts].find(([, c]) => c.email === email)?.[0] ?? null;
  },
  async updateContactEmail(id, email) {
    const c = contacts.get(id);
    if (!c) throw new GhlError("not found", 404);
    if ([...contacts].some(([k, o]) => o.email === email && k !== id)) {
      throw new GhlError("duplicate", 400);
    }
    c.email = email;
  },
};

/** The last event HighLevel got for this email. */
const lastFor = (email: string) => [...sent].reverse().find((s) => s.input.email === email);

async function ownerWithBrand(name: string) {
  const email = uniqueEmail();
  const { data } = await anonClient().auth.signUp({ email, password: "password123" });
  const userId = data.user!.id;
  const { data: rows } = await db.rpc("create_owner_tenant", { p_user_id: userId, p_name: name });
  const tenantId = rows![0].tenant_id;
  const { data: t } = await db
    .from("tenants")
    .select("organization_id")
    .eq("id", tenantId)
    .single();
  return { email, userId, tenantId, orgId: t!.organization_id! };
}

const cleanup: { userId: string; orgId: string }[] = [];
// Far ahead of any other test's rows, each step later than the last (Walter's 30 s gap).
let clock = Date.now() + 24 * 60 * 60_000;
const later = () => {
  clock += 5 * 60_000;
  const at = new Date(clock);
  return () => at;
};

afterAll(async () => {
  // account_deleted rows outlive their logins: leave nothing pending for the next test file.
  await db
    .from("crm_events")
    .delete()
    .in(
      "user_id",
      cleanup.map((c) => c.userId),
    );
  for (const c of cleanup) {
    await db.from("organizations").delete().eq("id", c.orgId);
    await db.auth.admin.deleteUser(c.userId).catch(() => undefined);
  }
});

describe("email_changed", () => {
  let owner: Awaited<ReturnType<typeof ownerWithBrand>>;
  const newEmail = uniqueEmail();

  beforeAll(async () => {
    owner = await ownerWithBrand("Move Cafe");
    cleanup.push(owner);
    // HighLevel already knows this person: one event sent under the old email.
    await queueForOwners(db, owner.orgId, { event: "trial_started", dedupeKey: "mv:trial" });
    await deliverCrmEvents({ db, client: ghl, now: later() });
  });

  it("is queued by the database when the email actually changes, with the old address", async () => {
    // An event from before the change, still waiting.
    await queueForOwners(db, owner.orgId, { event: "inactive", dedupeKey: "mv:inactive" });
    const { error } = await db.auth.admin.updateUserById(owner.userId, {
      email: newEmail,
      email_confirm: true,
    });
    expect(error).toBeNull();
    const { data } = await db
      .from("crm_events")
      .select("event, details, organization_id, status")
      .eq("user_id", owner.userId)
      .eq("event", "email_changed");
    expect(data).toEqual([
      {
        event: "email_changed",
        details: { old_email: owner.email },
        organization_id: owner.orgId,
        status: "pending",
      },
    ]);
  });

  it("moves the HighLevel contact first (no second contact), then the waiting events follow", async () => {
    const before = [...contacts].filter(([, c]) => c.email === owner.email);
    expect(before).toHaveLength(1);
    const contactId = before[0][0];

    await deliverCrmEvents({ db, client: ghl, now: later() });
    // The move went out before the older `inactive`, which waited for it.
    expect(contacts.get(contactId)?.email).toBe(newEmail);
    expect([...contacts.values()].filter((c) => c.email === owner.email)).toHaveLength(0);
    expect(lastFor(newEmail)?.contactId).toBe(contactId);
    expect(lastFor(newEmail)?.input.fields).toMatchObject({
      waggle_event: "email_changed",
      waggle_old_email: owner.email,
      waggle_business: "Move Cafe",
    });

    await deliverCrmEvents({ db, client: ghl, now: later() });
    expect(lastFor(newEmail)?.input.fields.waggle_event).toBe("inactive");
    expect(lastFor(newEmail)?.contactId).toBe(contactId);
    expect([...contacts.values()].filter((c) => c.email === newEmail)).toHaveLength(1);
  });

  it("a name-only change queues nothing", async () => {
    await db.auth.admin.updateUserById(owner.userId, { user_metadata: { full_name: "Ana" } });
    const { count } = await db
      .from("crm_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", owner.userId)
      .eq("event", "email_changed");
    expect(count).toBe(1);
  });
});

describe("cancel_undone", () => {
  it("the app and Stripe's webhook seeing the same undo queue it once", async () => {
    const owner = await ownerWithBrand("Keep Cafe");
    cleanup.push(owner);
    const key = "cancel_undone:sub_x:2026-12-01T10:00:00.000Z";
    await queueForOwners(db, owner.orgId, { event: "cancel_undone", dedupeKey: key });
    await queueForOwners(db, owner.orgId, { event: "cancel_undone", dedupeKey: key });
    const { count } = await db
      .from("crm_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", owner.userId)
      .eq("event", "cancel_undone");
    expect(count).toBe(1);
    await deliverCrmEvents({ db, client: ghl, now: later() });
    expect(lastFor(owner.email)?.input.fields).toMatchObject({
      waggle_event: "cancel_undone",
      waggle_ends_on: "",
    });
  });
});

describe("account_deleted", () => {
  it("a login that deletes itself still reaches HighLevel after it's gone", async () => {
    const owner = await ownerWithBrand("Gone Cafe");
    cleanup.push(owner);
    // What Delete login does: the soft delete, the queue, then the login goes.
    const { data: ready } = await db.rpc("prepare_login_deletion", { p_user: owner.userId });
    expect(ready).toBe(true);
    await queueAccountDeleted(db, {
      orgId: owner.orgId,
      via: "login_deleted",
      userIds: [owner.userId],
    });
    const { data: brand } = await db
      .from("tenants")
      .select("purge_after")
      .eq("id", owner.tenantId)
      .single();
    expect((await db.auth.admin.deleteUser(owner.userId)).error).toBeNull();

    const { data: row } = await db
      .from("crm_events")
      .select("id, status")
      .eq("user_id", owner.userId)
      .eq("event", "account_deleted")
      .single();
    expect(row?.status).toBe("pending");

    await deliverCrmEvents({ db, client: ghl, now: later() });
    expect(lastFor(owner.email)?.input.fields).toMatchObject({
      waggle_event: "account_deleted",
      waggle_deleted_on: brand!.purge_after!.slice(0, 10),
      waggle_business: "Gone Cafe",
    });
    // Sent, and the email it was kept for is dropped.
    const { data: after } = await db
      .from("crm_events")
      .select("status, details")
      .eq("id", row!.id)
      .single();
    expect(after?.status).toBe("sent");
    expect(after?.details).not.toHaveProperty("contact_email");
  });

  it("closing an organization is account_deleted for its owners, once", async () => {
    const owner = await ownerWithBrand("Personal Cafe");
    cleanup.push(owner);
    // A team organization (a personal one can't be closed), with one business.
    const { data: teamOrg } = await db.rpc("create_organization", {
      p_user: owner.userId,
      p_name: "Closed Co",
    });
    await db.rpc("create_brand_in_org", {
      p_org: teamOrg!,
      p_actor: owner.userId,
      p_name: "Closed Cafe",
    });
    const { error } = await db.rpc("close_organization", {
      p_org: teamOrg!,
      p_actor: owner.userId,
    });
    expect(error).toBeNull();
    await queueAccountDeleted(db, { orgId: teamOrg!, via: "organization_closed" });
    await queueAccountDeleted(db, { orgId: teamOrg!, via: "organization_closed" });
    const { data: rows } = await db
      .from("crm_events")
      .select("details")
      .eq("user_id", owner.userId)
      .eq("event", "account_deleted");
    expect(rows).toHaveLength(1);

    await deliverCrmEvents({ db, client: ghl, now: later() });
    const fields = lastFor(owner.email)?.input.fields;
    expect(fields).toMatchObject({
      waggle_event: "account_deleted",
      waggle_business: "Closed Cafe",
    });
    // The 3-month purge of its business.
    const { data: brand } = await db
      .from("tenants")
      .select("purge_after")
      .eq("organization_id", teamOrg!)
      .single();
    expect(fields?.waggle_deleted_on).toBe(brand!.purge_after!.slice(0, 10));
  });

  it("a login with an empty organization: the organization and login are gone, the event isn't", async () => {
    const email = uniqueEmail();
    const { data } = await anonClient().auth.signUp({ email, password: "password123" });
    const userId = data.user!.id;
    const { data: orgId } = await db.rpc("create_personal_org", { p_user: userId });
    cleanup.push({ userId, orgId: orgId! });
    // An event about that organization from before.
    await queueCrmEvent(db, { event: "inactive", userId, orgId: orgId!, dedupeKey: "empty:old" });
    await db.from("crm_events").update({ status: "sent" }).eq("user_id", userId);

    expect((await db.rpc("prepare_login_deletion", { p_user: userId })).data).toBe(true);
    const { data: org } = await db.from("organizations").select("id").eq("id", orgId!);
    expect(org).toEqual([]);
    await queueAccountDeleted(db, { orgId: orgId!, via: "login_deleted", userIds: [userId] });
    // The older row is kept with no organization, instead of being deleted with it.
    const { data: rows } = await db
      .from("crm_events")
      .select("event, organization_id")
      .eq("user_id", userId)
      .order("created_at");
    expect(rows).toEqual([
      { event: "inactive", organization_id: null },
      { event: "account_deleted", organization_id: null },
    ]);
    expect((await db.auth.admin.deleteUser(userId)).error).toBeNull();

    await deliverCrmEvents({ db, client: ghl, now: later() });
    expect(lastFor(email)?.input.fields).toMatchObject({
      waggle_event: "account_deleted",
      // Nothing is kept: removed the same day.
      waggle_deleted_on: new Date().toISOString().slice(0, 10),
      waggle_plan: "free",
    });
  });

  it("a deleted login's other rows still go with it, as before; only account_deleted stays", async () => {
    const owner = await ownerWithBrand("Quiet Cafe");
    cleanup.push(owner);
    await queueCrmEvent(db, {
      event: "inactive",
      userId: owner.userId,
      orgId: owner.orgId,
      dedupeKey: "gone:inactive",
    });
    await db.rpc("prepare_login_deletion", { p_user: owner.userId });
    await queueAccountDeleted(db, {
      orgId: owner.orgId,
      via: "login_deleted",
      userIds: [owner.userId],
    });
    expect((await db.auth.admin.deleteUser(owner.userId)).error).toBeNull();
    const { data } = await db.from("crm_events").select("event").eq("user_id", owner.userId);
    expect(data?.map((r) => r.event).sort()).toEqual(["account_deleted"]);
  });
});
