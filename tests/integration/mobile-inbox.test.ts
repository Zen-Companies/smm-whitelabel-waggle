import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { POST } from "@/app/api/mobile/v1/[action]/route";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// The phone app's Inbox through the real endpoint, with real local logins: Supabase Auth, RLS and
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
const PASSWORD = "password123";
const userIds: string[] = [];
const tenantIds: string[] = [];

interface Login {
  id: string;
  email: string;
  token: string;
}
let owner: Login;
let member: Login;
let stranger: Login;
/** The owner's business the tests work in. */
let harbour: string;
/** Another of the owner's businesses. */
let bloom: string;
/** A business with more than a page of senders. */
let busy: string;
let strangerBrand: string;
const accounts = new Map<string, string>();

async function signUp(): Promise<Login> {
  const email = uniqueEmail();
  const { data, error } = await anonClient().auth.signUp({ email, password: PASSWORD });
  if (error) throw error;
  const id = data.user!.id;
  userIds.push(id);
  await db.from("beta_access").upsert({ user_id: id, via: "existing" });
  return { id, email, token: data.session!.access_token };
}

async function brand(userId: string, name: string): Promise<string> {
  const { data, error } = await db.rpc("create_brand", { p_user_id: userId, p_name: name });
  if (error) throw error;
  const tenantId = data[0].tenant_id as string;
  tenantIds.push(tenantId);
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
  return tenantId;
}

async function orgOf(tenantId: string): Promise<string> {
  const { data } = await db.from("tenants").select("organization_id").eq("id", tenantId).single();
  return data!.organization_id!;
}

/** A DM in a conversation of its own, with a draft waiting when it waits for approval. */
async function message(
  tenantId: string,
  over: {
    status?: string;
    text?: string;
    category?: string;
    author?: string;
    /** Another of the business's accounts, on another platform. */
    account?: { id: string; platform: string };
  } = {},
) {
  const sender = `ig_${randomUUID().slice(0, 8)}`;
  const accountId = over.account?.id ?? accounts.get(tenantId)!;
  const { data: conversation, error: convError } = await db
    .from("conversations")
    .insert({
      tenant_id: tenantId,
      social_account_id: accountId,
      zernio_conversation_id: `conv_${randomUUID()}`,
      platform: over.account?.platform ?? "instagram",
      participant_external_id: sender,
      participant_name: over.author ?? "Maya R.",
      last_customer_message_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (convError) throw convError;
  const id = randomUUID();
  const status = over.status ?? "awaiting_approval";
  const { error } = await db.from("inbound_items").insert({
    id,
    tenant_id: tenantId,
    social_account_id: accountId,
    kind: "dm",
    sender_key: sender,
    zernio_message_id: `m_${id}`,
    conversation_id: conversation.id,
    author_name: over.author ?? "Maya R.",
    text: over.text ?? "Open on Sunday?",
    received_at: new Date().toISOString(),
    status,
    category: over.category ?? "faq",
  });
  if (error) throw error;
  if (status !== "awaiting_approval") return { id, draftId: "" };
  const { data: draft, error: draftError } = await db
    .from("drafts")
    .insert({ tenant_id: tenantId, item_id: id, body: "Yes, 9 to 5 on Sundays!" })
    .select("id")
    .single();
  if (draftError) throw draftError;
  return { id, draftId: draft.id };
}

async function call(action: string, login: Login, input: unknown = {}, open: string = harbour) {
  const response = await POST(
    new Request(`http://localhost:3000/api/mobile/v1/${action}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${login.token}`,
        "x-waggle-brand": open,
        "x-waggle-org": await orgOf(open),
      },
      body: JSON.stringify(input),
    }),
    { params: Promise.resolve({ action }) },
  );
  return { status: response.status, body: await response.json() };
}

const statusOf = async (id: string) =>
  (await db.from("inbound_items").select("status").eq("id", id).single()).data!.status;

const list = async (tab: string, open = harbour) =>
  (await call("approvals.loadInboxList", owner, { tab }, open)).body.data;

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", inject("supabaseUrl"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", inject("supabaseAnonKey"));
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", inject("supabaseServiceKey"));
  vi.stubEnv("SOCIAL_PROVIDER_MODE", "mock");
  vi.stubEnv("APP_URL", "http://localhost:3000");
  owner = await signUp();
  member = await signUp();
  stranger = await signUp();
  harbour = await brand(owner.id, "Harbour Bean");
  bloom = await brand(owner.id, "Bloom Florist");
  busy = await brand(owner.id, "Busy Bakery");
  strangerBrand = await brand(stranger.id, "Stranger Shop");
  // An Editor in the owner's organization: answers messages, but no brand settings.
  const { error } = await db.from("organization_members").insert({
    organization_id: await orgOf(harbour),
    user_id: member.id,
    role: "member",
    all_brands: true,
  });
  if (error) throw error;
  const { error: memberError } = await db
    .from("tenant_members")
    .insert({ tenant_id: harbour, user_id: member.id, role: "member" });
  if (memberError) throw memberError;
});

afterAll(async () => {
  for (const id of tenantIds) await db.from("tenants").delete().eq("id", id);
  for (const id of userIds) {
    await db.from("organizations").delete().eq("personal_of", id);
    await db.auth.admin.deleteUser(id);
  }
  vi.unstubAllEnvs();
});

describe("the lists", () => {
  it("a tab: its rows, the tabs' counts, and the same 100 rows the website shows", async () => {
    const rows = Array.from({ length: 101 }, (_, i) => i);
    for (const i of rows) await message(busy, { status: "escalated", author: `Person ${i}` });
    const forYou = await list("for_you", busy);
    expect(forYou.rows).toHaveLength(100);
    expect(forYou.tabs).toEqual([
      { key: "for_you", label: "For you", count: 101 },
      { key: "answered", label: "Answered", count: 0 },
      { key: "ignored", label: "Hidden", count: 0 },
    ]);
    expect(forYou.headline).toBe("101 things need you");
    expect(forYou.rows[0]).toMatchObject({
      needs: true,
      kind: "dm",
      platform: "instagram",
      heading: { label: expect.any(String), count: expect.any(Number) },
    });
    const answered = await list("answered", busy);
    expect(answered).toMatchObject({
      rows: [],
      empty: "no-replies",
      answeredFilters: expect.any(Array),
    });
  });

  it("For you's DM countdown: the words, red or not, and when to ask again; never a plan", async () => {
    await message(harbour, { status: "escalated" });
    const forYou = await list("for_you");
    expect(forYou.countdown).toEqual({
      text: expect.stringMatching(
        /^\d+ DMs? closes? (today|within a day) · \d+ h left (to reply|on the first)$/,
      ),
      urgent: false,
      refreshAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
    });
    expect(Date.parse(forYou.countdown.refreshAt)).toBeGreaterThan(Date.now());
    expect(forYou.countdown.text).not.toMatch(/Worker Bee|Solo/);
    // Only For you has it, as on the website.
    expect((await list("answered")).countdown).toBeNull();
  });

  it("messages too old to answer", async () => {
    const { status, body } = await call("catch-up.loadMissed", owner);
    expect([status, body.data]).toEqual([
      200,
      {
        title: "0 messages too old to answer",
        where: "Instagram",
        messages: [],
      },
    ]);
  });
});

describe("one message", () => {
  it("its card and its conversation", async () => {
    const { id, draftId } = await message(harbour);
    const { status, body } = await call("approvals.loadInboxItem", owner, { itemId: id });
    expect(status).toBe(200);
    expect(body.data).toMatchObject({
      elsewhere: null,
      tab: "for_you",
      card: "approval",
      canAnswer: true,
      item: { itemId: id, text: "Open on Sunday?", draft: { id: draftId } },
      thread: [expect.objectContaining({ from: "customer", text: "Open on Sunday?" })],
      person: { ignoredAt: null, canIgnore: true },
      replyMax: expect.any(Number),
      undoMs: 8000,
    });
    // What the item's screens show, not how it was sorted.
    expect(body.data.item).not.toHaveProperty("classifierUsed");
    expect(body.data.item).not.toHaveProperty("confidence");
    expect(body.data.item.draft).toHaveProperty("needsHumanReason");
    expect(body.data.item).toMatchObject({ status: "awaiting_approval", accountActive: true });
  });

  it("the longest reply is the one the website's cards take: the platform's limit when shorter", async () => {
    const { data: x, error } = await db
      .from("social_accounts")
      .insert({
        tenant_id: harbour,
        zernio_account_id: `acc_${randomUUID().slice(0, 8)}`,
        platform: "twitter",
      })
      .select("id")
      .single();
    if (error) throw error;
    const onX = await message(harbour, { account: { id: x.id, platform: "twitter" } });
    const onInstagram = await message(harbour);
    const read = async (itemId: string) =>
      (await call("approvals.loadInboxItem", owner, { itemId })).body.data.replyMax;
    expect(await read(onX.id)).toBe(280);
    expect(await read(onInstagram.id)).toBe(1000);
  });

  it("approve, then Undo within 8 seconds: back to waiting", async () => {
    const { id, draftId } = await message(harbour);
    const approve = { intent: "approve", itemId: id, draftId };
    expect((await call("approvals.decideDraft", owner, approve)).status).toBe(200);
    expect(await statusOf(id)).toBe("sending");
    const undo = await call("approvals.undoApprovalAction", owner, { itemId: id, draftId });
    expect(undo).toEqual({ status: 200, body: { ok: true, data: {} } });
    expect(await statusOf(id)).toBe("awaiting_approval");
  });

  it("a late Undo, and a second approve, say so in the website's words", async () => {
    const { id, draftId } = await message(harbour);
    const approve = { intent: "approve", itemId: id, draftId };
    expect((await call("approvals.decideDraft", owner, approve)).status).toBe(200);
    await db
      .from("drafts")
      .update({ decided_at: new Date(Date.now() - 20_000).toISOString() })
      .eq("id", draftId);
    const undo = await call("approvals.undoApprovalAction", owner, { itemId: id, draftId });
    expect([undo.status, undo.body.error]).toEqual([
      422,
      { code: "action_error", message: "Too late to undo: the reply is already on its way." },
    ]);
    const again = await call("approvals.decideDraft", owner, approve);
    expect([again.status, again.body.error.message]).toEqual([
      422,
      "This reply was already handled.",
    ]);
    expect(await statusOf(id)).toBe("sending");
  });

  it("mark handled: it goes to Hidden", async () => {
    const { id } = await message(harbour, { status: "escalated", category: "complaint" });
    expect((await call("approvals.loadInboxItem", owner, { itemId: id })).body.data.card).toBe(
      "held",
    );
    expect((await call("approvals.markHandledAction", owner, { itemId: id })).status).toBe(200);
    expect(await statusOf(id)).toBe("handled");
    const hidden = await list("ignored");
    expect(hidden.rows.map((r: { itemId: string }) => r.itemId)).toContain(id);
  });

  it("ignore a person, then Undo: they're back", async () => {
    const { id } = await message(harbour);
    expect((await call("approvals.ignorePersonAction", owner, { itemId: id })).body).toEqual({
      ok: true,
      data: { ok: true },
    });
    expect(await statusOf(id)).toBe("ignored");
    const undo = await call("approvals.unignorePersonAction", owner, { itemId: id, from: "undo" });
    expect(undo.body).toEqual({ ok: true, data: { ok: true } });
    expect(await statusOf(id)).toBe("awaiting_approval");
  });

  it("an Editor can't ignore a person: the website's words", async () => {
    const { id } = await message(harbour);
    const { status, body } = await call("approvals.ignorePersonAction", member, { itemId: id });
    expect(status).toBe(422);
    expect(body.error).toEqual({
      code: "action_error",
      message: "Your role here can't do that. Ask an Owner or Admin.",
    });
    const seen = await call("approvals.loadInboxItem", member, { itemId: id });
    expect(seen.body.data.person).toEqual({ ignoredAt: null, canIgnore: false });
    expect(await statusOf(id)).toBe("awaiting_approval");
  });

  it("a message of another of the owner's businesses: which one, and nothing of it", async () => {
    const { id } = await message(bloom, { text: "A secret about my order" });
    const { status, body } = await call("approvals.loadInboxItem", owner, { itemId: id });
    expect([status, body]).toEqual([
      200,
      {
        ok: true,
        data: {
          elsewhere: {
            organizationId: await orgOf(bloom),
            brandId: bloom,
            brandName: "Bloom Florist",
          },
        },
      },
    ]);
    expect(JSON.stringify(body)).not.toContain("secret");
  });

  it("another login's business → 403, for the read and for a decision", async () => {
    const { id, draftId } = await message(strangerBrand);
    const read = await call("approvals.loadInboxItem", owner, { itemId: id }, strangerBrand);
    expect([read.status, read.body.error.code]).toEqual([403, "brand_unavailable"]);
    const approve = { intent: "approve", itemId: id, draftId };
    const decided = await call("approvals.decideDraft", owner, approve, strangerBrand);
    expect([decided.status, decided.body.error.code]).toEqual([403, "brand_unavailable"]);
    expect(await statusOf(id)).toBe("awaiting_approval");
  });

  it("an unknown message → not found", async () => {
    const { status, body } = await call("approvals.loadInboxItem", owner, { itemId: randomUUID() });
    expect([status, body.error.code]).toEqual([404, "not_found"]);
  });
});
