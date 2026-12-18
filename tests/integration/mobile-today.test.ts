import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { POST } from "@/app/api/mobile/v1/[action]/route";
import { loadPlans } from "@/features/billing";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// The phone app's Today through the real endpoint, with real local logins: Supabase Auth, RLS and
// the website's own loaders and actions are the real ones. Stand-ins: a browser's cookies (none),
// the page cache, and after(), whose sending never runs here.
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => undefined,
    getAll: () => [],
    set: () => undefined,
    delete: () => undefined,
  }),
}));
vi.mock("next/cache", async (original) => ({
  ...(await original<typeof import("next/cache")>()),
  revalidatePath: () => undefined,
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: () => undefined,
}));

const db = serviceClient();
const userIds: string[] = [];
const tenantIds: string[] = [];

interface Login {
  id: string;
  token: string;
}
let owner: Login;
/** No account connected. */
let fresh: string;
/** Connected, nothing has come in. */
let quiet: string;
/** Connected, with replies to send and a message only the owner can answer. */
let busy: string;
/** Connected, nothing waiting, but Waggle hid something today. */
let calm: string;
const accounts = new Map<string, string>();
/** Every answer the app got, to look for prices and plan links. */
const answers: unknown[] = [];

/** A price, a checkout, the plan page, an upgrade link, or a plan named to buy. */
const SELLS =
  /\$\s?\d|checkout|stripe|\/plan\b|\/connect-more|upgrade=|upgrade to|\bSolo\b|\bBusiness\b|Worker Bee|soloUsd|monthlyUsd/i;

async function signUp(): Promise<Login> {
  const { data, error } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  if (error) throw error;
  userIds.push(data.user!.id);
  await db.from("beta_access").upsert({ user_id: data.user!.id, via: "existing" });
  return { id: data.user!.id, token: data.session!.access_token };
}

async function brand(name: string, connected: boolean, login = owner): Promise<string> {
  const { data, error } = await db.rpc("create_brand", { p_user_id: login.id, p_name: name });
  if (error) throw error;
  const tenantId = data[0].tenant_id as string;
  tenantIds.push(tenantId);
  if (connected) {
    const { data: account, error: accountError } = await db
      .from("social_accounts")
      .insert({
        tenant_id: tenantId,
        zernio_account_id: `acc_${randomUUID().slice(0, 8)}`,
        platform: "instagram",
      })
      .select("id")
      .single();
    if (accountError) throw accountError;
    accounts.set(tenantId, account.id);
  }
  return tenantId;
}

async function message(tenantId: string, status: string, author: string) {
  const sender = `ig_${randomUUID().slice(0, 8)}`;
  const { data: conversation, error: convError } = await db
    .from("conversations")
    .insert({
      tenant_id: tenantId,
      social_account_id: accounts.get(tenantId)!,
      zernio_conversation_id: `conv_${randomUUID()}`,
      platform: "instagram",
      participant_external_id: sender,
      participant_name: author,
      last_customer_message_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (convError) throw convError;
  const id = randomUUID();
  const { error } = await db.from("inbound_items").insert({
    id,
    tenant_id: tenantId,
    social_account_id: accounts.get(tenantId)!,
    kind: "dm",
    sender_key: sender,
    conversation_id: conversation.id,
    zernio_message_id: `m_${id}`,
    author_name: author,
    text: "Open on Sunday?",
    received_at: new Date().toISOString(),
    status,
    category: status === "escalated" ? "complaint" : "faq",
  });
  if (error) throw error;
  if (status !== "awaiting_approval") return { itemId: id, draftId: "" };
  const { data: draft, error: draftError } = await db
    .from("drafts")
    .insert({ tenant_id: tenantId, item_id: id, body: "Yes, 9 to 5 on Sundays!" })
    .select("id")
    .single();
  if (draftError) throw draftError;
  return { itemId: id, draftId: draft.id };
}

async function call(action: string, open: string, input: unknown = {}, login = owner) {
  const { data: org } = await db.from("tenants").select("organization_id").eq("id", open).single();
  const response = await POST(
    new Request(`http://localhost:3000/api/mobile/v1/${action}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${login.token}`,
        "x-waggle-brand": open,
        "x-waggle-org": org!.organization_id!,
        "x-waggle-time-zone": "Asia/Manila",
      },
      body: JSON.stringify(input),
    }),
    { params: Promise.resolve({ action }) },
  );
  const body = await response.json();
  answers.push(body);
  return { status: response.status, body };
}

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", inject("supabaseUrl"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", inject("supabaseAnonKey"));
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", inject("supabaseServiceKey"));
  vi.stubEnv("SOCIAL_PROVIDER_MODE", "mock");
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("QUIET_PATH_ENABLED", "false");
  owner = await signUp();
  fresh = await brand("Fresh Shop", false);
  quiet = await brand("Quiet Cafe", true);
  busy = await brand("Busy Bakery", true);
  calm = await brand("Calm Corner", true);
});

afterAll(async () => {
  for (const id of tenantIds) await db.from("tenants").delete().eq("id", id);
  for (const id of userIds) {
    await db.from("organizations").delete().eq("personal_of", id);
    await db.auth.admin.deleteUser(id);
  }
  vi.unstubAllEnvs();
});

describe("Today", () => {
  it("nothing connected: the one next step", async () => {
    const { status, body } = await call("today.loadToday", fresh);
    expect(status).toBe(200);
    expect(body.data).toMatchObject({
      free: false,
      state: "no-accounts",
      line: null,
      seeEverything: false,
      accounts: [],
      catchUp: null,
      idle: null,
      planNote: null,
      canSend: true,
    });
  });

  it("connected and quiet: Waggle is ready, and no rows of zeros", async () => {
    const { body } = await call("today.loadToday", quiet);
    expect(body.data).toMatchObject({
      free: false,
      state: "quiet",
      line: "Waggle is ready. Nothing has come in yet.",
      phoneRows: [],
      watching: ["Instagram"],
      ready: { items: [], more: 0, sendLabel: "Send" },
      onlyYou: { rows: [], count: 0 },
    });
    expect(["Good morning", "Good afternoon", "Good evening"]).toContain(body.data.greeting);
    expect(body.data.activity).toEqual([]);
    // Your week before its first check-up: when it runs, and Check now ready.
    expect(body.data.week).toMatchObject({
      initial: { kind: "idle" },
      subtitle: { checked: null, firstRun: expect.any(String) },
      tiles: [],
      gaps: [],
      gapsTitle: null,
    });
  });

  it("caught up: what Waggle did today", async () => {
    const hidden = await message(calm, "ignored", "Spam Bot");
    const { body } = await call("today.loadToday", calm);
    expect(body.data).toMatchObject({
      state: "caught-up",
      activity: [expect.objectContaining({ itemId: hidden.itemId, what: "ignored", kind: "dm" })],
    });
  });

  it("busy: replies to send, and Send all answers with what went and what didn't", async () => {
    const a = await message(busy, "awaiting_approval", "Maya R.");
    const b = await message(busy, "awaiting_approval", "Derek");
    await message(busy, "escalated", "Ana");
    const { body } = await call("today.loadToday", busy);
    expect(body.data).toMatchObject({
      state: "waiting",
      ready: { more: 0, sendLabel: "Send" },
      onlyYou: {
        count: 1,
        line: "One upset customer.",
        rows: [expect.objectContaining({ name: "Ana", chip: "Upset customer" })],
      },
      replyMax: expect.any(Number),
      undoMs: 8000,
    });
    const shown = body.data.ready.items.map((i: { itemId: string; draftId: string }) => i.itemId);
    expect(shown.toSorted()).toEqual([a.itemId, b.itemId].toSorted());
    // Derek's was answered elsewhere meanwhile: it's skipped, never sent twice.
    await db.from("inbound_items").update({ status: "handled" }).eq("id", b.itemId);
    const pairs = [a, b].map(({ itemId, draftId }) => ({ itemId, draftId }));
    const sent = await call("approvals.sendAllReadyAction", busy, { pairs });
    expect(sent).toEqual({ status: 200, body: { ok: true, data: { sent: 1, skipped: 1 } } });
    const { data: items } = await db
      .from("inbound_items")
      .select("id, status")
      .in("id", [a.itemId, b.itemId]);
    expect(Object.fromEntries(items!.map((i) => [i.id, i.status]))).toEqual({
      [a.itemId]: "sending",
      [b.itemId]: "handled",
    });
  });

  it("Free's Today, the week's check and the sending card answer too", async () => {
    expect((await call("today.loadFreeToday", busy)).body).toEqual({
      ok: true,
      data: { free: false },
    });
    expect((await call("approvals.sendingProgressAction", busy)).status).toBe(200);
    const checked = await call("weekly.weeklyProgressAction", busy, { runId: randomUUID() });
    expect(checked.body.data).toEqual({
      kind: "error",
      line: "Couldn't check right now. Try again soon.",
    });
  });

  it("a Free business at 80% of its replies: the note's words, never the upgrade line", async () => {
    // Another login, so these replies don't count on the other businesses' Today.
    const free = await signUp();
    const shop = await brand("Free Florist", true, free);
    const allowance = (await loadPlans(db)).free.replies;
    const used = Math.ceil(allowance * 0.8);
    const { itemId } = await message(shop, "sent", "Maya R.");
    const { error } = await db.from("drafts").insert(
      Array.from({ length: used }, () => ({
        tenant_id: shop,
        item_id: itemId,
        body: "Thanks!",
        status: "sent",
        owner_written: false,
        sent_at: new Date().toISOString(),
      })),
    );
    if (error) throw error;
    const { body } = await call("today.loadToday", shop, {}, free);
    expect(body.data.planNote).toEqual({
      title: `You've used ${used} of ${allowance} replies.`,
      body: expect.stringMatching(/^Resets on [A-Z][a-z]+ \d{1,2}\.$/),
    });
  });

  it("no price, checkout or plan link in any answer", () => {
    expect(answers.length).toBeGreaterThan(4);
    for (const answer of answers) expect(JSON.stringify(answer)).not.toMatch(SELLS);
  });
});
