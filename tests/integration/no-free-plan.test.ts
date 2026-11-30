import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sweepEndedFreeMonths } from "@/features/accounts/free-month-sweep";
import { endTrialNow } from "@/features/billing/end-trial";
import { saveSignupMode, loadSignupMode } from "@/features/billing/signup-mode";
import { billingFromSubscription } from "@/features/billing/subscription";
import {
  accountLimitKind,
  loadOrgAccess,
  loadOrgPlan,
  orgOnFree,
  replyLimitReached,
  roomForAnotherAccount,
} from "@/features/billing/usage";
import { MockSocialProvider } from "@/lib/social/mock";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// No Free plan for new sign-ups (board "No Free plan", approved 30 Nov), against local Supabase.
// Stripe and Zernio are fakes: no real calls (CLAUDE.md rule 14). The Staff switch is shared by
// the whole database, so it's put back to what it was after these tests.

const db = serviceClient();
const DAY = 86_400_000;
const userIds: string[] = [];
const tenantIds: string[] = [];
const orgIds: string[] = [];
let switchBefore: "trial" | "free" = "trial";
let staffId: string;

async function newOwner(name: string) {
  const { data, error } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  if (error || !data.user) throw error ?? new Error("no user");
  userIds.push(data.user.id);
  const { data: rows } = await db.rpc("create_owner_tenant", {
    p_user_id: data.user.id,
    p_name: name,
  });
  const tenantId = rows![0]!.tenant_id;
  tenantIds.push(tenantId);
  const { data: t } = await db
    .from("tenants")
    .select("organization_id")
    .eq("id", tenantId)
    .single();
  const orgId = t!.organization_id!;
  orgIds.push(orgId);
  return { userId: data.user.id, tenantId, orgId };
}

async function bill(
  orgId: string,
  fields: {
    status: string;
    plan?: string;
    trial_ends_at?: string | null;
    first_paid_at?: string | null;
    ended_at?: string | null;
  },
) {
  const { error } = await db.from("org_billing").upsert(
    {
      organization_id: orgId,
      stripe_customer_id: `cus_it_${orgId.slice(0, 8)}`,
      stripe_subscription_id: `sub_it_${orgId.slice(0, 8)}`,
      plan: fields.plan ?? "solo",
      trial_days: 30,
      ...fields,
    },
    { onConflict: "organization_id" },
  );
  if (error) throw error;
}

async function connect(tenantId: string, platform: string) {
  const zernioAccountId = `acc_${randomUUID().slice(0, 8)}`;
  const { data, error } = await db
    .from("social_accounts")
    .insert({ tenant_id: tenantId, zernio_account_id: zernioAccountId, platform })
    .select("id")
    .single();
  if (error) throw error;
  return { id: data.id, zernioAccountId };
}

beforeAll(async () => {
  // A Stripe key so the gate is on (nothing is ever sent to Stripe here).
  process.env.STRIPE_SECRET_KEY ??= "sk_test_integration_never_used";
  switchBefore = await loadSignupMode(db);
  await saveSignupMode(db, "trial", (await newOwner("Switch staff")).userId);
  staffId = userIds[0]!;
});

afterAll(async () => {
  await saveSignupMode(db, switchBefore, staffId);
  await db.from("signup_settings_changes").delete().eq("changed_by", staffId);
  for (const id of tenantIds) await db.from("tenants").delete().eq("id", id);
  for (const id of orgIds) await db.from("organizations").delete().eq("id", id);
  for (const id of userIds) await db.auth.admin.deleteUser(id);
});

describe("a new sign-up", () => {
  it("has no Free plan and is locked until its free month starts", async () => {
    const { orgId } = await newOwner("Harbour Bean");
    const org = await db.from("organizations").select("free_plan").eq("id", orgId).single();
    expect(org.data!.free_plan).toBe(false);
    expect((await loadOrgAccess(db, orgId)).access).toEqual({ open: false, reason: "start" });
    expect(await orgOnFree(db, orgId)).toBe(false);

    await bill(orgId, {
      status: "trialing",
      trial_ends_at: new Date(Date.now() + 30 * DAY).toISOString(),
    });
    expect((await loadOrgAccess(db, orgId)).access).toEqual({ open: true });
  });
});

describe("the free month", () => {
  it("connects 1 account; a 2nd opens Start Solo now; paying now lifts it to Solo's 3", async () => {
    const { orgId, tenantId } = await newOwner("Corner Bakery");
    await bill(orgId, {
      status: "trialing",
      trial_ends_at: new Date(Date.now() + 25 * DAY).toISOString(),
    });
    expect(await roomForAnotherAccount(db, tenantId)).toBe(true);
    await connect(tenantId, "instagram");
    // Phone and SMS don't count, as today.
    await connect(tenantId, "sms");
    expect(await roomForAnotherAccount(db, tenantId)).toBe(false);
    expect(await accountLimitKind(db, orgId)).toBe("free_month");
    const plan = await loadOrgPlan(db, orgId);
    expect(plan).toMatchObject({ plan: "solo", freeMonth: true, extraAccounts: 0 });
    expect(plan!.details.accounts).toBe(1);

    // "Start Solo now · $49": Stripe (a fake) ends the trial and charges; the app stores it.
    const sub = {
      id: `sub_it_${orgId.slice(0, 8)}`,
      status: "active",
      customer: `cus_it_${orgId.slice(0, 8)}`,
      cancel_at_period_end: false,
      trial_end: Math.floor(Date.now() / 1000),
      trial_start: Math.floor((Date.now() - 5 * DAY) / 1000),
      metadata: { organization_id: orgId },
      items: {
        data: [
          {
            quantity: 1,
            current_period_end: Math.floor((Date.now() + 30 * DAY) / 1000),
            price: { lookup_key: "waggle_solo_monthly" },
          },
        ],
      },
    };
    const update = vi.fn(async () => sub);
    const stripe = {
      subscriptions: { retrieve: vi.fn(async () => ({ id: sub.id, status: "trialing" })), update },
    } as unknown as { subscriptions: Pick<Stripe["subscriptions"], "retrieve" | "update"> };
    const r = await endTrialNow(stripe, sub.id, `end-trial:${orgId}:k`);
    expect(r.ok).toBe(true);
    expect(update).toHaveBeenCalledWith(
      sub.id,
      expect.objectContaining({ trial_end: "now", payment_behavior: "error_if_incomplete" }),
      { idempotencyKey: `end-trial:${orgId}:k` },
    );
    await db
      .from("org_billing")
      .update({
        ...billingFromSubscription(sub as unknown as Stripe.Subscription),
        first_paid_at: new Date().toISOString(),
      })
      .eq("organization_id", orgId);

    // The tapped connect carries on: Solo has room for 3.
    expect(await roomForAnotherAccount(db, tenantId)).toBe(true);
    const paid = await loadOrgPlan(db, orgId);
    expect(paid).toMatchObject({ plan: "solo", freeMonth: false });
    expect(paid!.details.accounts).toBe(3);
    expect(await accountLimitKind(db, orgId)).toBe("plan");
  });
});

describe("a free month that ended unpaid", () => {
  it("locks, stops drafting, and disconnects its accounts only after 3 days", async () => {
    const { orgId, tenantId } = await newOwner("Quiet Florist");
    const account = await connect(tenantId, "instagram");
    await bill(orgId, {
      status: "past_due",
      trial_ends_at: new Date(Date.now() - 2 * DAY).toISOString(),
    });
    expect((await loadOrgAccess(db, orgId)).access).toEqual({
      open: false,
      reason: "trial_ended",
    });
    expect(await replyLimitReached(db, tenantId, new Date())).toBe(true);

    const social = new MockSocialProvider();
    const disconnect = vi.spyOn(social, "disconnectAccount");
    const sweep = () =>
      sweepEndedFreeMonths({ db, social: () => social, shouldContinue: () => true, limit: 1000 });

    // Day 2: within the grace, nothing.
    await sweep();
    expect(disconnect).not.toHaveBeenCalledWith(
      expect.objectContaining({ accountId: account.zernioAccountId }),
    );

    // Day 4: removed from Zernio, marked, audited.
    await bill(orgId, {
      status: "past_due",
      trial_ends_at: new Date(Date.now() - 4 * DAY).toISOString(),
    });
    await sweep();
    expect(disconnect).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: account.zernioAccountId }),
    );
    const row = await db.from("social_accounts").select("status").eq("id", account.id).single();
    expect(row.data!.status).toBe("disconnected");
    const b = await db
      .from("org_billing")
      .select("accounts_released_at")
      .eq("organization_id", orgId)
      .single();
    expect(b.data!.accounts_released_at).not.toBeNull();
    const audit = await db
      .from("audit_log")
      .select("action, details")
      .eq("tenant_id", tenantId)
      .eq("action", "account_disconnected");
    expect(
      audit.data!.some((a) => (a.details as { reason?: string }).reason === "free_month_unpaid"),
    ).toBe(true);

    // Again: idempotent, nothing more.
    const calls = disconnect.mock.calls.length;
    await sweep();
    expect(disconnect.mock.calls.length).toBe(calls);
  });

  it("paying within the 3 days keeps everything connected", async () => {
    const { orgId, tenantId } = await newOwner("Paid In Time");
    const account = await connect(tenantId, "facebook");
    await bill(orgId, {
      status: "active",
      trial_ends_at: new Date(Date.now() - 5 * DAY).toISOString(),
      first_paid_at: new Date(Date.now() - 3 * DAY).toISOString(),
    });
    const social = new MockSocialProvider();
    const disconnect = vi.spyOn(social, "disconnectAccount");
    await sweepEndedFreeMonths({
      db,
      social: () => social,
      shouldContinue: () => true,
      limit: 1000,
    });
    expect(disconnect).not.toHaveBeenCalledWith(
      expect.objectContaining({ accountId: account.zernioAccountId }),
    );
    expect((await loadOrgAccess(db, orgId)).access).toEqual({ open: true });
  });
});

describe("a paid plan that ended (approved 30 Nov)", () => {
  const sweep = (social: MockSocialProvider) =>
    sweepEndedFreeMonths({ db, social: () => social, shouldContinue: () => true, limit: 1000 });
  const paidEnded = (orgId: string, endedDaysAgo: number) =>
    bill(orgId, {
      status: "canceled",
      trial_ends_at: new Date(Date.now() - 90 * DAY).toISOString(),
      first_paid_at: new Date(Date.now() - 80 * DAY).toISOString(),
      ended_at: new Date(Date.now() - endedDaysAgo * DAY).toISOString(),
    });

  it("locks and disconnects 3 days after Stripe ended the subscription, not before", async () => {
    const { orgId, tenantId } = await newOwner("Lapsed Barber");
    const account = await connect(tenantId, "instagram");
    await paidEnded(orgId, 2);
    expect((await loadOrgAccess(db, orgId)).access).toEqual({ open: false, reason: "plan_ended" });
    const social = new MockSocialProvider();
    const disconnect = vi.spyOn(social, "disconnectAccount");
    await sweep(social);
    expect(disconnect).not.toHaveBeenCalledWith(
      expect.objectContaining({ accountId: account.zernioAccountId }),
    );

    await paidEnded(orgId, 4);
    await sweep(social);
    expect(disconnect).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: account.zernioAccountId }),
    );
    const row = await db
      .from("social_accounts")
      .select("status, released_at")
      .eq("id", account.id)
      .single();
    expect(row.data!.status).toBe("disconnected");
    // Removed on purpose: no reconnect email or banner.
    expect(row.data!.released_at).not.toBeNull();
    const audit = await db
      .from("audit_log")
      .select("details")
      .eq("tenant_id", tenantId)
      .eq("action", "account_disconnected");
    expect(
      audit.data!.some((a) => (a.details as { reason?: string }).reason === "paid_plan_ended"),
    ).toBe(true);
    const orgAudit = await db
      .from("organization_audit")
      .select("details")
      .eq("organization_id", orgId)
      .eq("action", "billing.free_month_accounts_released");
    expect(orgAudit.data![0]!.details).toMatchObject({
      reason: "paid_plan_ended",
      disconnected: 1,
    });

    // Idempotent.
    const calls = disconnect.mock.calls.length;
    await sweep(social);
    expect(disconnect.mock.calls.length).toBe(calls);
  });

  it("restarting within the 3 days disconnects nothing", async () => {
    const { orgId, tenantId } = await newOwner("Came Back Gym");
    const account = await connect(tenantId, "facebook");
    await paidEnded(orgId, 2);
    // A new subscription, paid today.
    await bill(orgId, { status: "active", ended_at: null });
    await db
      .from("org_billing")
      .update({ ended_at: new Date(Date.now() - 5 * DAY).toISOString() })
      .eq("organization_id", orgId);
    const social = new MockSocialProvider();
    const disconnect = vi.spyOn(social, "disconnectAccount");
    await sweep(social);
    expect(disconnect).not.toHaveBeenCalledWith(
      expect.objectContaining({ accountId: account.zernioAccountId }),
    );
    expect((await loadOrgAccess(db, orgId)).access).toEqual({ open: true });
  });

  it("a legacy Free organization that paid and ended is treated like any ended paid plan", async () => {
    const { orgId, tenantId } = await newOwner("Old Free Then Paid");
    await db.from("organizations").update({ free_plan: true }).eq("id", orgId);
    const account = await connect(tenantId, "instagram");
    await paidEnded(orgId, 4);
    // It falls back to Free (never locked), as before.
    expect((await loadOrgAccess(db, orgId)).access).toEqual({ open: true });
    const social = new MockSocialProvider();
    const disconnect = vi.spyOn(social, "disconnectAccount");
    await sweep(social);
    expect(disconnect).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: account.zernioAccountId }),
    );
  });
});

describe("existing Free organizations", () => {
  it("stay exactly as they are: Free limits and pop-ups, a 3-account trial, never swept", async () => {
    const { orgId, tenantId } = await newOwner("Old Friend Café");
    // As the migration marked every organization at the cutover.
    await db.from("organizations").update({ free_plan: true }).eq("id", orgId);
    expect((await loadOrgAccess(db, orgId)).access).toEqual({ open: true });
    expect(await orgOnFree(db, orgId)).toBe(true);
    const account = await connect(tenantId, "instagram");
    expect(await accountLimitKind(db, orgId)).toBe("free");

    // Their trial keeps Solo's 3 accounts.
    await bill(orgId, {
      status: "trialing",
      trial_ends_at: new Date(Date.now() + 10 * DAY).toISOString(),
    });
    expect((await loadOrgPlan(db, orgId))!.details.accounts).toBe(3);

    // A trial that ended unpaid falls back to Free, connected, untouched by the sweep.
    await bill(orgId, {
      status: "canceled",
      trial_ends_at: new Date(Date.now() - 9 * DAY).toISOString(),
      ended_at: new Date(Date.now() - 9 * DAY).toISOString(),
    });
    const social = new MockSocialProvider();
    const disconnect = vi.spyOn(social, "disconnectAccount");
    await sweepEndedFreeMonths({
      db,
      social: () => social,
      shouldContinue: () => true,
      limit: 1000,
    });
    expect(disconnect).not.toHaveBeenCalledWith(
      expect.objectContaining({ accountId: account.zernioAccountId }),
    );
    expect((await loadOrgAccess(db, orgId)).access).toEqual({ open: true });
    expect(await orgOnFree(db, orgId)).toBe(true);
  });
});

describe("Staff → Switches: New sign-ups start on", () => {
  it("Free brings today's sign-up back for new organizations, and is kept with who flipped it", async () => {
    expect(await saveSignupMode(db, "free", staffId)).toEqual({ changed: true });
    expect(await saveSignupMode(db, "free", staffId)).toEqual({ changed: false });
    const { orgId } = await newOwner("Switched Back Deli");
    const org = await db.from("organizations").select("free_plan").eq("id", orgId).single();
    expect(org.data!.free_plan).toBe(true);
    expect((await loadOrgAccess(db, orgId)).access).toEqual({ open: true });
    expect(await orgOnFree(db, orgId)).toBe(true);
    const log = await db
      .from("signup_settings_changes")
      .select("before, after")
      .eq("changed_by", staffId)
      .order("created_at", { ascending: false })
      .limit(1)
      .single();
    expect(log.data).toEqual({ before: "trial", after: "free" });

    // Back to the free month: the next one is locked again, the Free one keeps Free.
    await saveSignupMode(db, "trial", staffId);
    const next = await newOwner("After The Flip");
    expect((await loadOrgAccess(db, next.orgId)).access).toEqual({
      open: false,
      reason: "start",
    });
    expect((await loadOrgAccess(db, orgId)).access).toEqual({ open: true });
  });
});
