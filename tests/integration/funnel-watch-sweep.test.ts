import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sweepFunnelAlerts, type FunnelSweepDeps } from "@/features/funnel-watch";
import type { Json } from "@/lib/supabase/database.types";
import type { RoamClient } from "@/lib/roam";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// Funnel drop-off alerts (4 Dec): the minute job's sweep against the real tables, with a fake Roam.
// The sweep is global (the whole outbox, the watcher's start time), so this file empties the outbox
// first and puts the watcher's state back afterwards.
const db = serviceClient();
const base = new Date();
/** The sweep's clock: 31 minutes after the test owners opened checkout. */
const later = new Date(base.getTime() + 31 * 60_000);
const userIds: string[] = [];
const tenantIds: string[] = [];
const orgIds: string[] = [];
let savedState: { key: string; value: Json }[] = [];

function fakeRoam(opts: { failFirst?: boolean; fail?: (text: string) => boolean } = {}) {
  const calls: { text: string; key: string }[] = [];
  let failNext = opts.failFirst ?? false;
  const client: RoamClient = {
    async post(_target, text, idempotencyKey) {
      calls.push({ text, key: idempotencyKey });
      if (failNext || opts.fail?.(text)) {
        failNext = false;
        throw new Error("Roam chat.post failed: HTTP 503");
      }
    },
  };
  return { client, calls };
}

/** n queued rows straight into the outbox, oldest first; their subject keys share `prefix`. */
async function queueRows(prefix: string, n: number, kind = "never_connected", attempts = 0) {
  const { error } = await db.from("funnel_alerts").insert(
    Array.from({ length: n }, (_, i) => ({
      kind,
      subject_key: `${prefix}-${i}`,
      payload: { text: `${prefix} alert ${i}` },
      attempts,
      created_at: new Date(base.getTime() + i * 1_000).toISOString(),
    })),
  );
  if (error) throw error;
}

const statusesOf = async (prefix: string) =>
  Object.fromEntries(
    (
      (
        await db
          .from("funnel_alerts")
          .select("subject_key, status")
          .like("subject_key", `${prefix}-%`)
      ).data ?? []
    ).map((r) => [r.subject_key, r.status]),
  );

/** Moves every sent alert and the last roll-up out of the flood window. */
async function clearFloodWindow() {
  await db
    .from("funnel_alerts")
    .update({ sent_at: new Date(later.getTime() - 2 * 60 * 60_000).toISOString() })
    .eq("status", "sent");
  await setState("rollup_at", null);
}

/** Never the real gowaggle.ai from CI; the offer check is skipped anyway (see beforeAll). */
const noSite: typeof fetch = async () => new Response("", { status: 503 });

const deps = (roam: RoamClient | null, now = later, fetchImpl = noSite): FunnelSweepDeps => ({
  db,
  roam,
  target: { userIds: ["U-test"] },
  appUrl: "https://app.test",
  now,
  shouldContinue: () => true,
  fetchImpl,
});

/** The offer check counts as done at `later`, so every sweep here skips it unless a test clears it. */
const setOfferCheckedAtLater = () =>
  db.from("funnel_watch_state").upsert({
    key: "offer",
    value: { status: "ok", checkedAt: later.toISOString(), missing: [], unexpected: [] },
  });

async function setState(key: string, at: Date | null) {
  if (at === null) await db.from("funnel_watch_state").delete().eq("key", key);
  else await db.from("funnel_watch_state").upsert({ key, value: { at: at.toISOString() } });
}

/** An owner with an organization and a business, signed up and at checkout at `base`. */
async function ownerAtCheckout(name: string): Promise<{ userId: string; tenantId: string }> {
  const { data, error } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  if (error || !data.user) throw error ?? new Error("no user");
  const userId = data.user.id;
  userIds.push(userId);
  const { data: t } = await db.rpc("create_owner_tenant", { p_user_id: userId, p_name: name });
  const tenantId = t![0].tenant_id;
  tenantIds.push(tenantId);
  const { data: org, error: orgError } = await db
    .from("organizations")
    .insert({ name, created_by: userId })
    .select("id")
    .single();
  if (orgError) throw orgError;
  orgIds.push(org.id);
  await db
    .from("organization_members")
    .upsert({ organization_id: org.id, user_id: userId, role: "owner" });
  await db.from("tenants").update({ organization_id: org.id }).eq("id", tenantId);
  const { error: stepError } = await db.from("journey_steps").insert([
    { user_id: userId, step: "signup_done", at: base.toISOString() },
    {
      user_id: userId,
      step: "checkout_opened",
      at: base.toISOString(),
      organization_id: org.id,
    },
  ]);
  if (stepError) throw stepError;
  return { userId, tenantId };
}

const alertsOf = async (userId: string) =>
  (await db.from("funnel_alerts").select("*").eq("user_id", userId)).data ?? [];

beforeAll(async () => {
  const { data } = await db
    .from("funnel_watch_state")
    .select("key, value")
    .in("key", ["started_at", "rollup_at", "offer", "offer_attempt", "summary_day"]);
  savedState = data ?? [];
  await setOfferCheckedAtLater();
  await db.from("funnel_alerts").delete().not("id", "is", null);
  await setState("rollup_at", null);
  // Watching since just before this file's owners did anything.
  await setState("started_at", new Date(base.getTime() - 1_000));
});

afterAll(async () => {
  await db.from("funnel_alerts").delete().not("id", "is", null);
  await db
    .from("funnel_watch_state")
    .delete()
    .in("key", ["started_at", "rollup_at", "offer", "offer_attempt", "summary_day"]);
  if (savedState.length) await db.from("funnel_watch_state").insert(savedState);
  await db.from("audit_log").delete().in("tenant_id", tenantIds);
  await db.from("journey_steps").delete().in("user_id", userIds);
  await db.from("organization_members").delete().in("user_id", userIds);
  await db.from("tenants").delete().in("id", tenantIds);
  await db.from("organizations").delete().in("id", orgIds);
  for (const id of userIds) await db.auth.admin.deleteUser(id);
});

describe("sweepFunnelAlerts", () => {
  it("an owner who left checkout 31 min ago gets one post, and only one", async () => {
    const owner = await ownerAtCheckout("Sweep IT Bakery");
    const roam = fakeRoam();

    const first = await sweepFunnelAlerts(deps(roam.client));
    expect(first).toEqual({ queued: 1, sent: 1, rolledUp: 0, failed: 0 });
    expect(roam.calls).toHaveLength(1);
    expect(roam.calls[0].text).toContain("Sweep IT Bakery");
    const rows = await alertsOf(owner.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "left_checkout", status: "sent", attempts: 0 });
    expect(rows[0].sent_at).not.toBeNull();
    expect(roam.calls[0].key).toBe(rows[0].id);

    const { data: audits } = await db
      .from("audit_log")
      .select("action, actor")
      .eq("tenant_id", owner.tenantId)
      .eq("action", "funnel_alert.queued");
    expect(audits).toEqual([{ action: "funnel_alert.queued", actor: "system" }]);

    const second = await sweepFunnelAlerts(deps(roam.client));
    expect(second).toEqual({ queued: 0, sent: 0, rolledUp: 0, failed: 0 });
    expect(roam.calls).toHaveLength(1);
  });

  it("Roam failing once: the row stays queued, the next run posts it with the same key", async () => {
    const owner = await ownerAtCheckout("Sweep IT Florist");
    const roam = fakeRoam({ failFirst: true });

    const first = await sweepFunnelAlerts(deps(roam.client));
    expect(first).toMatchObject({ queued: 1, sent: 0, failed: 1 });
    const [failed] = await alertsOf(owner.userId);
    expect(failed).toMatchObject({ status: "queued", attempts: 1, sent_at: null });
    expect(failed.last_error).toContain("503");

    const second = await sweepFunnelAlerts(deps(roam.client));
    expect(second).toMatchObject({ queued: 0, sent: 1, failed: 0 });
    const [sent] = await alertsOf(owner.userId);
    expect(sent.status).toBe("sent");
    expect(roam.calls).toHaveLength(2);
    expect(roam.calls[0].key).toBe(failed.id);
    expect(roam.calls[1].key).toBe(failed.id);
  });

  it("13 queued: 10 posts, then one roll-up, and the other 3 become rolled_up", async () => {
    // The two alerts above went out over an hour before this run.
    await clearFloodWindow();
    const prefix = `it-flood-${crypto.randomUUID()}`;
    const kinds = ["never_connected", "quit_setup"] as const;
    const { error } = await db.from("funnel_alerts").insert(
      Array.from({ length: 13 }, (_, i) => ({
        kind: kinds[i % 2],
        subject_key: `${prefix}-${i}`,
        payload: { text: `alert ${i}` },
        created_at: new Date(base.getTime() + i * 1_000).toISOString(),
      })),
    );
    expect(error).toBeNull();
    const roam = fakeRoam();

    const summary = await sweepFunnelAlerts(deps(roam.client));
    expect(summary).toEqual({ queued: 0, sent: 10, rolledUp: 3, failed: 0 });
    expect(roam.calls).toHaveLength(11);
    expect(roam.calls.slice(0, 10).map((c) => c.text)).toEqual(
      Array.from({ length: 10 }, (_, i) => `alert ${i}`),
    );
    // Alerts 10, 11, 12: never_connected, quit_setup, never_connected.
    expect(roam.calls[10].text).toMatch(/^10\+ drop-offs in the last hour: /);

    const { data: rows } = await db
      .from("funnel_alerts")
      .select("subject_key, status")
      .like("subject_key", `${prefix}-%`);
    const rolled = (rows ?? []).filter((r) => r.status === "rolled_up").map((r) => r.subject_key);
    expect(rolled.sort()).toEqual([`${prefix}-10`, `${prefix}-11`, `${prefix}-12`]);
    expect((rows ?? []).filter((r) => r.status === "sent")).toHaveLength(10);

    const { data: state } = await db
      .from("funnel_watch_state")
      .select("value")
      .eq("key", "rollup_at")
      .single();
    expect(state?.value).toEqual({ at: later.toISOString() });
    expect(roam.calls[10].key).toBe(`funnel-rollup:${later.toISOString().slice(0, 13)}`);
  });

  it("a failed post stops posting for the run; the rest stay queued for next minute", async () => {
    await clearFloodWindow();
    const prefix = `it-failroll-${crypto.randomUUID()}`;
    await queueRows(prefix, 12);
    const roam = fakeRoam({ fail: (t) => t === `${prefix} alert 0` });

    const summary = await sweepFunnelAlerts(deps(roam.client));
    // Circuit breaker: one failed post, no further posts and no roll-up this run.
    expect(summary).toEqual({ queued: 0, sent: 0, rolledUp: 0, failed: 1 });
    expect(roam.calls).toHaveLength(1);
    const statuses = await statusesOf(prefix);
    expect(Object.values(statuses).every((s) => s === "queued")).toBe(true);
    const { data: untouched } = await db
      .from("funnel_alerts")
      .select("attempts")
      .like("subject_key", `${prefix}-%`)
      .neq("subject_key", `${prefix}-0`);
    expect((untouched ?? []).every((r) => r.attempts === 0)).toBe(true);
    await db.from("funnel_alerts").delete().like("subject_key", `${prefix}-%`);
  });

  it("a failed roll-up post is not retried that hour; its rows stay queued", async () => {
    await clearFloodWindow();
    const prefix = `it-rollfail-${crypto.randomUUID()}`;
    await queueRows(prefix, 12);
    const roam = fakeRoam({ fail: (t) => t.startsWith("10+ drop-offs") });

    const first = await sweepFunnelAlerts(deps(roam.client));
    expect(first).toEqual({ queued: 0, sent: 10, rolledUp: 0, failed: 1 });
    const statuses = await statusesOf(prefix);
    expect(statuses[`${prefix}-10`]).toBe("queued");
    expect(statuses[`${prefix}-11`]).toBe("queued");
    // rollup_at went down before the post, so the next run in the hour posts no second roll-up.
    const { data: state } = await db
      .from("funnel_watch_state")
      .select("value")
      .eq("key", "rollup_at")
      .single();
    expect(state?.value).toEqual({ at: later.toISOString() });

    const second = await sweepFunnelAlerts(deps(roam.client, new Date(later.getTime() + 60_000)));
    expect(second).toEqual({ queued: 0, sent: 0, rolledUp: 0, failed: 0 });
    expect(roam.calls.filter((c) => c.text.startsWith("10+ drop-offs"))).toHaveLength(1);
    await db.from("funnel_alerts").delete().like("subject_key", `${prefix}-%`);
  });

  it("offer drift: queued and posted in the same sweep, then not checked again within the hour", async () => {
    await clearFloodWindow();
    await db.from("funnel_alerts").delete().eq("status", "queued");
    await db.from("funnel_watch_state").delete().in("key", ["offer", "offer_attempt"]);
    const { data: settings } = await db
      .from("signup_settings")
      .select("new_signups")
      .eq("id", true)
      .single();
    await db.from("signup_settings").update({ new_signups: "free" }).eq("id", true);
    const promoId = `offer-it-${crypto.randomUUID().slice(0, 8)}`;
    await db
      .from("promotions")
      .insert({ id: promoId, name: "Offer IT", kind: "seasonal", enabled: true });
    try {
      // gowaggle.ai on 2 Dec: Start free and No card, no free month in the hero.
      const page = `<html><body><section id="top"><h1>Your socials, handled.</h1>
        <a href="https://app.gowaggle.ai/signup">Start free →</a><p>No card. Connect 1 platform.</p></section></body></html>`;
      let fetched = 0;
      const site: typeof fetch = async () => {
        fetched++;
        return new Response(page, { status: 200 });
      };
      const roam = fakeRoam();

      const first = await sweepFunnelAlerts(deps(roam.client, later, site));
      expect(first).toMatchObject({ sent: 1, offer: "drift" });
      const text =
        'Offer mismatch: gowaggle.ai is missing "first month is free" while the seasonal free month is on.';
      expect(roam.calls.map((c) => c.text)).toEqual([text]);
      const { data: rows } = await db
        .from("funnel_alerts")
        .select("*")
        .like("subject_key", "offer:%");
      expect(rows).toHaveLength(1);
      expect(rows?.[0]).toMatchObject({
        kind: "offer_drift",
        subject_key: "offer:drift:init",
        status: "sent",
        organization_id: null,
        tenant_id: null,
        user_id: null,
        payload: { text },
      });

      const second = await sweepFunnelAlerts(
        deps(roam.client, new Date(later.getTime() + 60_000), site),
      );
      expect(second).not.toHaveProperty("offer");
      expect(fetched).toBe(1);
      expect(roam.calls).toHaveLength(1);
    } finally {
      await db.from("funnel_alerts").delete().like("subject_key", "offer:%");
      await db.from("promotions").delete().eq("id", promoId);
      if (settings) await db.from("signup_settings").update(settings).eq("id", true);
      await setOfferCheckedAtLater();
    }
  });

  it("the 5th failed attempt marks a row failed and it is not retried", async () => {
    await clearFloodWindow();
    const prefix = `it-giveup-${crypto.randomUUID()}`;
    await queueRows(prefix, 1, "never_connected", 4);
    const roam = fakeRoam({ fail: () => true });

    expect(await sweepFunnelAlerts(deps(roam.client))).toMatchObject({ sent: 0, failed: 1 });
    const { data: row } = await db
      .from("funnel_alerts")
      .select("status, attempts")
      .eq("subject_key", `${prefix}-0`)
      .single();
    expect(row).toEqual({ status: "failed", attempts: 5 });

    await sweepFunnelAlerts(deps(roam.client));
    expect(roam.calls).toHaveLength(1);
    await db.from("funnel_alerts").delete().like("subject_key", `${prefix}-%`);
  });

  it("first run with old drop-offs in the data: started_at is set and nothing is posted", async () => {
    const owner = await ownerAtCheckout("Sweep IT Barber");
    await setState("started_at", null);
    const roam = fakeRoam();

    const first = await sweepFunnelAlerts(deps(roam.client));
    expect(first).toEqual({ queued: 0, sent: 0, rolledUp: 0, failed: 0 });
    const { data: state } = await db
      .from("funnel_watch_state")
      .select("value")
      .eq("key", "started_at")
      .single();
    expect(state?.value).toEqual({ at: later.toISOString() });

    // The checkout was left before the watcher started, so later runs never alert on it either.
    const second = await sweepFunnelAlerts(deps(roam.client, new Date(later.getTime() + 60_000)));
    expect(second.queued).toBe(0);
    expect(roam.calls).toHaveLength(0);
    expect(await alertsOf(owner.userId)).toEqual([]);
  });

  it("two sweeps on the same day send one summary to Jason", async () => {
    await setState("started_at", new Date(base.getTime() - 1_000));
    await db.from("funnel_watch_state").delete().eq("key", "summary_day");
    const nine = new Date("2099-12-03T14:00:00Z"); // 09:00 in New York

    // The summary's posts go to Jason's id, never the alert target.
    const posts: { userIds: string[] | undefined; key: string }[] = [];
    const client: RoamClient = {
      async post(target, _text, key) {
        posts.push({ userIds: target.userIds, key });
      },
    };
    const run = (now: Date) => sweepFunnelAlerts({ ...deps(client, now), jasonUserId: "U-jason" });

    expect((await run(nine)).summary).toBe("sent");
    expect((await run(new Date(nine.getTime() + 60_000))).summary).toBe("not_due");

    const summaries = posts.filter((p) => p.key.startsWith("summary:"));
    expect(summaries).toHaveLength(1);
    expect(summaries[0].userIds).toEqual(["U-jason"]);
    await db.from("funnel_watch_state").delete().eq("key", "summary_day");
  });

  it("roam: null is off: nothing is read or written", async () => {
    await setState("started_at", null);
    const before = await db.from("funnel_alerts").select("id", { count: "exact", head: true });

    expect(await sweepFunnelAlerts(deps(null))).toMatchObject({ off: true });

    const after = await db.from("funnel_alerts").select("id", { count: "exact", head: true });
    expect(after.count).toBe(before.count);
    const { data: state } = await db
      .from("funnel_watch_state")
      .select("key")
      .eq("key", "started_at");
    expect(state).toEqual([]);
  });
});
