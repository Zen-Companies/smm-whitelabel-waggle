import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { MockSocialProvider } from "@/lib/social/mock";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

vi.mock("server-only", () => ({}));
const { scheduleSavedPosts, scheduleWantedPosts } =
  await import("@/features/setup/next-posts-schedule");

// Onboarding fix 5 (4 Dec): the 3 saved posts are scheduled however the owner paid; only paid
// businesses, newest first; one with nowhere to post words is skipped; a post the owner
// cancelled stays cancelled. Zernio is the in-process mock (rule 14).
const db = serviceClient();
const social = new MockSocialProvider("https://app.test");
const deps = { db, social: () => social };
const DAY = 86_400_000;
const userIds: string[] = [];
const tenants: string[] = [];

async function business(
  name: string,
  opts: { bill?: Record<string, unknown> | null; platform?: string },
) {
  const { data } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  userIds.push(data.user!.id);
  const { data: rows } = await db.rpc("create_owner_tenant", {
    p_user_id: data.user!.id,
    p_name: name,
  });
  const tenantId = rows![0]!.tenant_id;
  tenants.push(tenantId);
  await db
    .from("tenants")
    .update({ zernio_profile_id: `prof_${randomUUID().slice(0, 8)}` })
    .eq("id", tenantId);
  const { data: t } = await db
    .from("tenants")
    .select("organization_id")
    .eq("id", tenantId)
    .single();
  const orgId = t!.organization_id!;
  if (opts.bill !== null) {
    const { error } = await db.from("org_billing").upsert(
      {
        organization_id: orgId,
        stripe_customer_id: `cus_np_${orgId.slice(0, 8)}`,
        stripe_subscription_id: `sub_np_${orgId.slice(0, 8)}`,
        plan: "solo",
        billing_interval: "month",
        status: "active",
        first_paid_at: new Date().toISOString(),
        card_checked_at: new Date().toISOString(),
        ...opts.bill,
      },
      { onConflict: "organization_id" },
    );
    if (error) throw error;
  }
  if (opts.platform) {
    const { error } = await db.from("social_accounts").insert({
      tenant_id: tenantId,
      zernio_account_id: `acc_${randomUUID().slice(0, 8)}`,
      platform: opts.platform,
      username: "np",
    });
    if (error) throw error;
  }
  const day = new Date(Date.now() + 3 * DAY).toISOString().slice(0, 10);
  const { error } = await db.from("setup_post_ideas").insert(
    [1, 2, 3].map((position) => ({
      tenant_id: tenantId,
      position,
      title: `Post ${position}`,
      content: `Fresh bread, post ${position}.`,
      plan_day: day,
      plan_time: "09:00",
      time_zone: "UTC",
      planned_for: `${day}T09:00:00Z`,
    })),
  );
  if (error) throw error;
  return { tenantId, orgId };
}

const ideas = async (tenantId: string) =>
  (
    await db
      .from("setup_post_ideas")
      .select("id, claim, post_id, schedule_wanted_at, schedule_skipped_at, schedule_skip_reason")
      .eq("tenant_id", tenantId)
      .order("position")
  ).data!;
const audits = async (tenantId: string, action: string) =>
  (
    await db
      .from("audit_log")
      .select("*", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("action", action)
  ).count;

let paidFb: { tenantId: string; orgId: string };
let paidIg: { tenantId: string; orgId: string };
let unchecked: { tenantId: string; orgId: string };
let unpaid: { tenantId: string; orgId: string };

beforeAll(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = inject("supabaseUrl");
  process.env.SUPABASE_SERVICE_ROLE_KEY = inject("supabaseServiceKey");
  unpaid = await business("Unpaid Bakery", { bill: null, platform: "facebook" });
  unchecked = await business("Unchecked Bakery", {
    bill: { status: "trialing", first_paid_at: null, card_checked_at: null },
    platform: "facebook",
  });
  paidIg = await business("Instagram Bakery", { bill: {}, platform: "instagram" });
  paidFb = await business("Facebook Bakery", { bill: {}, platform: "facebook" });
});

afterAll(async () => {
  for (const id of tenants) {
    await db.from("posts").delete().eq("tenant_id", id);
    // The businesses go too (their accounts with them): other tests poll every Facebook Page.
    const { error } = await db.from("tenants").delete().eq("id", id);
    if (error) console.error("next-posts-due cleanup", error.message);
  }
  for (const id of userIds) await db.auth.admin.deleteUser(id);
});

describe("next_posts_due + the jobs step", () => {
  it("selects only paid businesses (card checked), newest first", async () => {
    const { data, error } = await db.rpc("next_posts_due", {
      p_since: new Date(Date.now() - DAY).toISOString(),
      p_limit: 100,
    });
    expect(error).toBeNull();
    const mine = (data ?? []).map((r) => r.tenant_id).filter((id) => tenants.includes(id));
    expect(mine).toEqual([paidFb.tenantId, paidIg.tenantId]);
  });

  it("is not callable by signed-in users", async () => {
    const { error } = await anonClient().rpc("next_posts_due", {
      p_since: new Date(Date.now() - DAY).toISOString(),
      p_limit: 10,
    });
    expect(error).not.toBeNull();
  });

  it("schedules a paid business's posts (never tapped Start my free month); skips Instagram-only", async () => {
    const r = await scheduleWantedPosts({
      ...deps,
      shouldContinue: () => true,
      onlyTenants: tenants,
    });
    expect(r).toMatchObject({ businesses: 1, scheduled: 3, skipped: 1 });
    const fb = await ideas(paidFb.tenantId);
    expect(fb.every((i) => i.claim === "schedule" && i.post_id && i.schedule_wanted_at)).toBe(true);
    expect(await audits(paidFb.tenantId, "next_posts_wanted")).toBe(1);
    expect(await audits(paidFb.tenantId, "next_post_scheduled")).toBe(3);
    const ig = await ideas(paidIg.tenantId);
    expect(ig.every((i) => i.schedule_skip_reason === "no_text_platform" && !i.claim)).toBe(true);
    expect(await audits(paidIg.tenantId, "next_posts_schedule_skipped")).toBe(1);
    expect((await ideas(unpaid.tenantId)).every((i) => !i.claim && !i.schedule_wanted_at)).toBe(
      true,
    );
    expect((await ideas(unchecked.tenantId)).every((i) => !i.claim)).toBe(true);

    // Run again: nothing left to do, nothing twice.
    const again = await scheduleWantedPosts({
      ...deps,
      shouldContinue: () => true,
      onlyTenants: tenants,
    });
    expect(again).toMatchObject({ businesses: 0, scheduled: 0, skipped: 0 });
    expect(await audits(paidFb.tenantId, "next_post_scheduled")).toBe(3);
  });

  it("a post the owner cancelled in Posts is never scheduled again", async () => {
    const [first] = await ideas(paidFb.tenantId);
    await db.from("posts").update({ status: "cancelled" }).eq("id", first.post_id!);
    const r = await scheduleSavedPosts(deps, {
      tenantId: paidFb.tenantId,
      organizationId: paidFb.orgId,
      actor: "system",
    });
    expect(r.scheduled).toBe(0);
    const [after] = await ideas(paidFb.tenantId);
    expect(after.post_id).toBe(first.post_id);
    expect(after.schedule_skip_reason).toBe("cancelled");
    await scheduleSavedPosts(deps, {
      tenantId: paidFb.tenantId,
      organizationId: paidFb.orgId,
      actor: "system",
    });
    expect(await audits(paidFb.tenantId, "next_posts_schedule_skipped")).toBe(1);
  });
});
