import { createHash, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { POST } from "@/app/api/mobile/v1/[action]/route";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// The phone app's endpoint through its real Route Handler, with real local logins: Supabase Auth,
// RLS and the website's own actions are the real ones. Only what a running Next server provides is
// a stand-in: cookies (a browser's, which must not count) and the page cache.
const browser = vi.hoisted(() => ({ cookies: {} as Record<string, string>, writes: 0 }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) =>
      name in browser.cookies ? { name, value: browser.cookies[name] } : undefined,
    getAll: () => Object.entries(browser.cookies).map(([name, value]) => ({ name, value })),
    set: () => void browser.writes++,
    delete: () => void browser.writes++,
  }),
}));
vi.mock("next/cache", async (original) => ({
  ...(await original<typeof import("next/cache")>()),
  revalidatePath: () => undefined,
}));

// What happens to the login right after the endpoint's own check of the open brand.
const between = vi.hoisted(() => ({ run: null as null | (() => Promise<void>) }));
vi.mock("@/features/tenants", async (original) => {
  const real = await original<typeof import("@/features/tenants")>();
  return {
    ...real,
    openBrandIds: async () => {
      const open = await real.openBrandIds();
      await between.run?.();
      return open;
    },
  };
});

const db = serviceClient();
const auth = `${inject("supabaseUrl")}/auth/v1`;
const PASSWORD = "password123";
const userIds: string[] = [];
const tenantIds: string[] = [];
const clientIds: string[] = [];

interface Login {
  id: string;
  email: string;
  token: string;
}
let owner: Login;
let stranger: Login;
let harbour: string;
let bloom: string;
let strangerBrand: string;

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
  tenantIds.push(data[0].tenant_id);
  return data[0].tenant_id;
}

async function orgOf(tenantId: string): Promise<string> {
  const { data } = await db.from("tenants").select("organization_id").eq("id", tenantId).single();
  return data!.organization_id!;
}

async function unread(tenantId: string, count: number) {
  const { error } = await db.from("notifications").insert(
    Array.from({ length: count }, () => ({
      tenant_id: tenantId,
      kind: "needs_you",
      needs_action: true,
      dedupe_key: `test:${randomUUID()}`,
    })),
  );
  if (error) throw error;
}

/** An AI assistant's token, as Supabase's OAuth server gives it (mcp-oauth.test.ts). */
async function assistantToken(login: Login): Promise<string> {
  const redirectUri = "https://claude.ai/api/mcp/auth_callback";
  const registered = await fetch(`${auth}/oauth/clients/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Claude",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  const { client_id } = (await registered.json()) as { client_id: string };
  clientIds.push(client_id);
  const verifier = randomBytes(32).toString("base64url");
  const start = await fetch(
    `${auth}/oauth/authorize?${new URLSearchParams({
      response_type: "code",
      client_id,
      redirect_uri: redirectUri,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      state: "s1",
    })}`,
    { redirect: "manual" },
  );
  const authorizationId = new URL(start.headers.get("location")!, auth).searchParams.get(
    "authorization_id",
  )!;
  const user = anonClient();
  await user.auth.signInWithPassword({ email: login.email, password: PASSWORD });
  await user.auth.oauth.getAuthorizationDetails(authorizationId);
  const { data: approved } = await user.auth.oauth.approveAuthorization(authorizationId, {
    skipBrowserRedirect: true,
  });
  const tokens = await fetch(`${auth}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: new URL(approved!.redirect_url).searchParams.get("code")!,
      redirect_uri: redirectUri,
      client_id,
      code_verifier: verifier,
    }),
  });
  return ((await tokens.json()) as { access_token: string }).access_token;
}

async function call(
  action: string,
  token: string | null,
  { input = {}, org, open }: { input?: unknown; org?: string; open?: string } = {},
) {
  const response = await POST(
    new Request(`http://localhost:3000/api/mobile/v1/${action}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(org ? { "x-waggle-org": org } : {}),
        ...(open ? { "x-waggle-brand": open } : {}),
      },
      body: JSON.stringify(input),
    }),
    { params: Promise.resolve({ action }) },
  );
  return { status: response.status, body: await response.json() };
}

const contactsAdded = async (tenantId: string) => {
  const { count } = await db
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("action", "contact_added");
  return count;
};

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", inject("supabaseUrl"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", inject("supabaseAnonKey"));
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", inject("supabaseServiceKey"));
  vi.stubEnv("SOCIAL_PROVIDER_MODE", "mock");
  vi.stubEnv("APP_URL", "http://localhost:3000");
  owner = await signUp();
  stranger = await signUp();
  harbour = await brand(owner.id, "Harbour Bean");
  bloom = await brand(owner.id, "Bloom Florist");
  strangerBrand = await brand(stranger.id, "Stranger Shop");
  await unread(harbour, 1);
  await unread(bloom, 2);
  await unread(strangerBrand, 3);
  await db
    .from("tenants")
    .update({ zernio_profile_id: `prof_${randomUUID()}` })
    .eq("id", bloom);
});

afterAll(async () => {
  for (const id of tenantIds) await db.from("tenants").delete().eq("id", id);
  for (const id of userIds) {
    await db.from("organizations").delete().eq("personal_of", id);
    await db.auth.admin.deleteUser(id);
  }
  for (const id of clientIds) await db.auth.admin.oauth.deleteClient(id);
  vi.unstubAllEnvs();
});

describe("a signed-in app", () => {
  it("reads the brand it has open, and its first one when it names none", async () => {
    const count = (open?: string, org?: string) =>
      call("alerts.fetchUnreadCount", owner.token, { open, org });
    expect(await count(bloom, await orgOf(bloom))).toEqual({
      status: 200,
      body: { ok: true, data: 2 },
    });
    expect(await count(harbour)).toEqual({ status: 200, body: { ok: true, data: 1 } });
    expect(await count()).toEqual({ status: 200, body: { ok: true, data: 1 } });
  });

  it("changes something through the website's own action", async () => {
    const input = { name: "Ana Cruz", email: "ana@example.com" };
    const added = await call("contacts.addContact", owner.token, { input, open: bloom });
    expect(added).toEqual({
      status: 200,
      body: { ok: true, data: { savedAt: expect.any(Number) } },
    });
    expect(await contactsAdded(bloom)).toBe(1);
    expect(browser.writes).toBe(0);
  });

  it("gets the action's own words when it says no", async () => {
    expect(
      await call("contacts.addContact", owner.token, { input: { name: " " }, open: bloom }),
    ).toEqual({
      status: 422,
      body: {
        ok: false,
        error: { code: "action_error", message: "Add their name.", field: "name" },
      },
    });
    const input = { intent: "reject", itemId: randomUUID(), draftId: randomUUID() };
    expect((await call("approvals.decideDraft", owner.token, { input })).body.error.message).toBe(
      "This message is no longer here.",
    );
  });

  it("input the action can't take → 400", async () => {
    const input = { intent: "send", itemId: "x", draftId: "y" };
    const { status, body } = await call("approvals.decideDraft", owner.token, { input });
    expect([status, body.error.code]).toEqual([400, "bad_input"]);
  });
});

describe("refused", () => {
  const refusal = async (reply: ReturnType<typeof call>) => {
    const { status, body } = await reply;
    return [status, body.error?.code];
  };

  it("no token, garbage, or a token changed to another login → 401", async () => {
    const [header, claims, signature] = owner.token.split(".");
    const forged = [
      header,
      Buffer.from(
        JSON.stringify({
          ...JSON.parse(Buffer.from(claims, "base64url").toString()),
          sub: stranger.id,
        }),
      ).toString("base64url"),
      signature,
    ].join(".");
    for (const token of [null, "garbage", "a.b.c", forged]) {
      expect(await refusal(call("alerts.fetchUnreadCount", token))).toEqual([
        401,
        "unauthenticated",
      ]);
    }
  });

  it("a signed-out login's token → 401", async () => {
    const client = anonClient();
    const { data } = await client.auth.signInWithPassword({
      email: owner.email,
      password: PASSWORD,
    });
    const token = data.session!.access_token;
    expect((await call("alerts.fetchUnreadCount", token)).status).toBe(200);
    await client.auth.signOut({ scope: "local" });
    expect(await refusal(call("alerts.fetchUnreadCount", token))).toEqual([401, "unauthenticated"]);
  });

  it("a browser's cookies are not a login here", async () => {
    browser.cookies = { waggle_brand: harbour };
    expect(await refusal(call("alerts.fetchUnreadCount", null))).toEqual([401, "unauthenticated"]);
    browser.cookies = {};
  });

  it("another login's brand or organization → 403, and nothing is written anywhere", async () => {
    const before = await contactsAdded(bloom);
    const input = { name: "Ana Cruz" };
    const org = await orgOf(strangerBrand);
    for (const open of [{ open: strangerBrand }, { org }, { open: bloom, org }]) {
      expect(await refusal(call("contacts.addContact", owner.token, { input, ...open }))).toEqual([
        403,
        "brand_unavailable",
      ]);
    }
    expect(await contactsAdded(strangerBrand)).toBe(0);
    expect(await contactsAdded(bloom)).toBe(before);
  });

  it("a brand lost between the check and the action → 403, and nothing is written", async () => {
    const lost = await brand(owner.id, "Lost Shop");
    // The login's first brand can take a contact, so a fallback would write there.
    await db
      .from("tenants")
      .update({ zernio_profile_id: `prof_${randomUUID()}` })
      .eq("id", harbour);
    const before = await Promise.all([harbour, bloom].map(contactsAdded));
    between.run = async () => {
      const { error } = await db
        .from("tenant_members")
        .delete()
        .eq("tenant_id", lost)
        .eq("user_id", owner.id);
      if (error) throw error;
    };
    try {
      const input = { name: "Ana Cruz" };
      expect(
        await refusal(call("contacts.addContact", owner.token, { input, open: lost })),
      ).toEqual([403, "brand_unavailable"]);
    } finally {
      between.run = null;
    }
    expect(await contactsAdded(lost)).toBe(0);
    expect(await Promise.all([harbour, bloom].map(contactsAdded))).toEqual(before);
  });

  it("an AI assistant's real token → 403, though Supabase accepts it", async () => {
    const token = await assistantToken(owner);
    const { data } = await anonClient().auth.getUser(token);
    expect(data.user?.id).toBe(owner.id);
    expect(await refusal(call("alerts.fetchUnreadCount", token))).toEqual([
      403,
      "client_not_allowed",
    ]);
    expect(await refusal(call("contacts.addContact", token, { input: 1 }))).toEqual([
      403,
      "client_not_allowed",
    ]);
    expect(await refusal(call("toString", token))).toEqual([404, "unknown_action"]);
  });
});
