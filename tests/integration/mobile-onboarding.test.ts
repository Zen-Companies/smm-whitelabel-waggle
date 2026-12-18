import { createHash, randomUUID } from "node:crypto";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from "vitest";
import { POST } from "@/app/api/mobile/v1/[action]/route";
import { createServerClient } from "@supabase/ssr";
import { startConnect } from "@/features/accounts";
import { addBrand } from "@/features/tenants";
import { getSocialProvider } from "@/lib/social";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// Signing up and onboarding from the phone app, through the real endpoint with real local logins.
// The social platforms are the mock. Only what a running Next server provides is a stand-in:
// cookies, headers, the page cache, and after(), whose work runs when a test asks (afterwards).
const server = vi.hoisted(() => ({
  later: [] as (() => unknown)[],
  cookieWrites: 0,
  /** A browser's cookies, for the one test that isn't the app. */
  cookies: new Map<string, string>(),
  /** Staff → Platforms, changed for one test only. */
  statuses: new Map<string, "available">(),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "user-agent": "Waggle/1.0 (iPhone)" }),
  cookies: async () => ({
    get: (name: string) =>
      server.cookies.has(name) ? { name, value: server.cookies.get(name)! } : undefined,
    getAll: () => [...server.cookies].map(([name, value]) => ({ name, value })),
    has: (name: string) => server.cookies.has(name),
    set: () => void server.cookieWrites++,
    delete: () => void server.cookieWrites++,
  }),
}));
vi.mock("next/cache", async (original) => ({
  ...(await original<typeof import("next/cache")>()),
  revalidatePath: () => undefined,
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (work: () => unknown) => void server.later.push(work),
  connection: async () => undefined,
}));
vi.mock("@/features/platforms", async (original) => {
  const real = await original<typeof import("@/features/platforms")>();
  return {
    ...real,
    // What a new database has: each platform's default. What staff chose in this one is never read,
    // and the last sign-in (one row for everyone) is never written.
    loadPlatformStatuses: async () =>
      new Map([
        ...real.SWITCHABLE.map((p) => [p.id, real.resolveStatus(p, null)] as const),
        ...server.statuses,
      ]),
    recordSignin: async () => undefined,
  };
});
const afterwards = async () => {
  for (const work of server.later.splice(0)) await work();
};

const db = serviceClient();
const PASSWORD = "password123";
const userIds: string[] = [];
const orgIds: string[] = [];

interface Login {
  id: string;
  token: string;
  org: string;
}
type Owner = Login & { brand: string };

async function must<T extends { error: unknown }>(work: PromiseLike<T>): Promise<T> {
  const result = await work;
  if (result.error) throw result.error;
  return result;
}

async function call(
  action: string,
  login: { token: string } | null,
  input: unknown = {},
  open?: string,
  org?: string,
) {
  const response = await POST(
    new Request(`http://localhost:3000/api/mobile/v1/${action}`, {
      method: "POST",
      headers: {
        ...(login ? { authorization: `Bearer ${login.token}` } : {}),
        ...(open ? { "x-waggle-brand": open } : {}),
        ...(org ? { "x-waggle-org": org } : {}),
        "x-waggle-time-zone": "Asia/Manila",
      },
      body: JSON.stringify(input),
    }),
    { params: Promise.resolve({ action }) },
  );
  return { status: response.status, body: await response.json() };
}
/** What a working action answered. */
async function data(...args: Parameters<typeof call>) {
  const { status, body } = await call(...args);
  expect([args[0], status, body.error]).toEqual([args[0], 200, undefined]);
  return body.data;
}

async function signUp({ freePlan = true } = {}): Promise<Login> {
  const email = uniqueEmail();
  const { data: made } = await must(anonClient().auth.signUp({ email, password: PASSWORD }));
  const id = made.user!.id;
  userIds.push(id);
  await must(db.from("beta_access").upsert({ user_id: id, via: "existing" }));
  await must(db.from("user_contact").insert({ user_id: id, phone: "+15550100123" }));
  const { data: org } = await must(db.rpc("create_personal_org", { p_user: id }));
  orgIds.push(org!);
  await must(db.from("organizations").update({ free_plan: freePlan }).eq("id", org!));
  return { id, token: made.session!.access_token, org: org! };
}

async function newOwner(): Promise<Owner> {
  const login = await signUp();
  const { data: made } = await must(
    db.rpc("create_brand_in_org", { p_org: login.org, p_actor: login.id, p_name: "Harbour Bean" }),
  );
  return { ...login, brand: made![0].tenant_id };
}

async function teammate(owner: Owner): Promise<Login> {
  const login = await signUp();
  const member = { user_id: login.id, role: "member" };
  await must(
    db
      .from("organization_members")
      .insert({ ...member, organization_id: owner.org, all_brands: true }),
  );
  await must(
    db
      .from("tenant_members")
      .upsert({ ...member, tenant_id: owner.brand }, { onConflict: "tenant_id,user_id" }),
  );
  return login;
}

async function connect(brand: string, platform = "instagram"): Promise<string> {
  const { data: made } = await must(
    db
      .from("social_accounts")
      .insert({
        tenant_id: brand,
        platform,
        zernio_account_id: `acc_${randomUUID()}`,
        username: "harbour",
        status: "active",
      })
      .select("id")
      .single(),
  );
  return made!.id;
}

/** An owner signed in to the website: their cookies are this test's browser. */
async function browserOwner(): Promise<{ id: string; org: string; brand: string }> {
  const email = uniqueEmail();
  const browser = createServerClient(inject("supabaseUrl"), inject("supabaseAnonKey"), {
    cookies: {
      getAll: () => [],
      setAll: (all) => all.forEach(({ name, value }) => server.cookies.set(name, value)),
    },
  });
  const { data: made } = await must(browser.auth.signUp({ email, password: PASSWORD }));
  userIds.push(made.user!.id);
  await must(db.from("beta_access").upsert({ user_id: made.user!.id, via: "existing" }));
  const { data: org } = await must(db.rpc("create_personal_org", { p_user: made.user!.id }));
  orgIds.push(org!);
  const { data: brand } = await must(
    db.rpc("create_brand_in_org", { p_org: org!, p_actor: made.user!.id, p_name: "Web Shop" }),
  );
  return { id: made.user!.id, org: org!, brand: brand![0].tenant_id };
}

/** Team: as many brands as they like. */
const onTeam = (org: string) =>
  must(
    db.from("org_billing").insert({
      organization_id: org,
      stripe_customer_id: `cus_it_${randomUUID()}`,
      stripe_subscription_id: `sub_it_${randomUUID()}`,
      plan: "business",
      status: "active",
      trial_days: 30,
    }),
  );

const brandsOf = async (login: Login) =>
  (await must(db.from("tenants").select("id, zernio_profile_id").eq("organization_id", login.org)))
    .data!;
const triesOf = async (brand: string) =>
  (
    await must(
      db
        .from("connect_attempts")
        .select("platform, mode, outcome, error, origin_screen, first_account")
        .eq("tenant_id", brand)
        .order("started_at"),
    )
  ).data!;

beforeAll(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", inject("supabaseUrl"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", inject("supabaseAnonKey"));
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", inject("supabaseServiceKey"));
  vi.stubEnv("SOCIAL_PROVIDER_MODE", "mock");
  vi.stubEnv("LLM_MODE", "mock");
  vi.stubEnv("APP_URL", "http://localhost:3000");
});
beforeEach(() => {
  vi.stubEnv("QUIET_PATH_ENABLED", "true");
  server.later.length = 0;
  server.statuses.clear();
  server.cookies.clear();
});
afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  for (const id of orgIds) {
    await db.from("tenants").delete().eq("organization_id", id);
    await db.from("organizations").delete().eq("id", id);
  }
  for (const id of userIds) await db.auth.admin.deleteUser(id);
  expect(server.cookieWrites).toBe(0);
  vi.unstubAllEnvs();
});

describe("signing up", () => {
  it("sign up, sign in, then the phone step and Connect", async () => {
    const email = uniqueEmail();
    const input = { fullName: "Ana Cruz", email, password: PASSWORD };
    expect(await call("tenants.signUp", null, input)).toEqual({
      status: 200,
      body: { ok: true, data: null, next: { route: "phone", params: { next: "/connect" } } },
    });

    // The app signs in with Supabase itself: sign-up's own session never reaches it.
    const { data: session } = await must(
      anonClient().auth.signInWithPassword({ email, password: PASSWORD }),
    );
    const me = { token: session.session!.access_token };
    userIds.push(session.user!.id);
    expect(session.user!.user_metadata.full_name).toBe("Ana Cruz");
    await must(db.from("beta_access").upsert({ user_id: session.user!.id, via: "existing" }));

    const first = await data("auth.afterSignIn", me);
    expect(first).toEqual({ organizationId: expect.any(String), joined: false });
    orgIds.push(first.organizationId);
    expect(await data("auth.afterSignIn", me)).toEqual(first);
    await must(db.from("organizations").update({ free_plan: true }).eq("id", first.organizationId));

    expect((await data("setup.current", me)).route).toBe("phone");
    const bad = await call("account.savePhoneAfterSignup", me, { phoneCountry: "US", phone: "12" });
    expect([bad.status, bad.body.error.code]).toEqual([422, "action_error"]);
    const phone = { phoneCountry: "US", phone: "2025550143", smsConsent: "on" };
    const saved = await call("account.savePhoneAfterSignup", me, phone);
    expect(saved.body.next).toEqual({ route: "connect", params: {} });
    expect(await data("setup.current", me)).toEqual({
      route: "connect",
      params: {},
      step: 1,
      orgId: first.organizationId,
      brandId: null,
    });
  });

  it("says what's wrong in the website's words, and that an email has a login already", async () => {
    const email = uniqueEmail();
    const short = await call("tenants.signUp", null, { fullName: "Ana", email, password: "short" });
    expect(short.body.error).toEqual({
      code: "action_error",
      message: "Use at least 8 characters",
    });
    const { data: made } = await must(anonClient().auth.signUp({ email, password: PASSWORD }));
    userIds.push(made.user!.id);
    const again = { fullName: "Ana", email, password: PASSWORD };
    expect(await data("tenants.signUp", null, again)).toEqual({ existing: true });
  });

  it("a password reset answers the same whoever asks", async () => {
    const email = uniqueEmail();
    expect(await data("tenants.requestPasswordReset", null, { email })).toEqual({ sent: email });
  });

  it("an invited teammate joins the organization that invited them", async () => {
    const owner = await newOwner();
    const { data: user } = await db.auth.admin.createUser({
      email: uniqueEmail(),
      password: PASSWORD,
      email_confirm: true,
    });
    userIds.push(user.user!.id);
    const { data: session } = await must(
      anonClient().auth.signInWithPassword({ email: user.user!.email!, password: PASSWORD }),
    );
    const me = { token: session.session!.access_token };
    const token = randomUUID().replaceAll("-", "");
    await must(
      db.from("organization_invites").insert({
        organization_id: owner.org,
        email: user.user!.email!,
        role: "member",
        all_brands: true,
        token_hash: createHash("sha256").update(token).digest("hex"),
        invited_by: owner.id,
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    );
    const joined = { organizationId: owner.org, joined: true };
    expect(await data("auth.afterSignIn", me, { invite: token })).toEqual(joined);
    const { data: mine } = await must(
      db.from("organizations").select("id").eq("personal_of", user.user!.id).single(),
    );
    orgIds.push(mine!.id);
  });
});

describe("a team's first business", () => {
  /** An organization shared with others, with no business yet. */
  async function team(login: Login, role = "owner"): Promise<string> {
    const { data: org } = await must(
      db
        .from("organizations")
        .insert({ name: "Harbour Group", created_by: login.id })
        .select("id")
        .single(),
    );
    orgIds.push(org!.id);
    await must(
      db.from("organization_members").insert({
        organization_id: org!.id,
        user_id: login.id,
        role,
        all_brands: true,
      }),
    );
    return org!.id;
  }
  const inOrg = (login: Login, org: string, action: string, input: unknown = {}) =>
    call(action, login, input, undefined, org);
  const namesIn = async (org: string) =>
    (await must(db.from("tenants").select("id, name, name_pending").eq("organization_id", org)))
      .data!;

  it("is asked for its name, made in the open organization, and its id comes back", async () => {
    const login = await signUp();
    const org = await team(login);
    const asked = await inOrg(login, org, "setup.loadConnectScreen");
    expect(asked.body.data).toMatchObject({ hasBrand: false, mayConnect: true, nameFirst: true });

    const blank = await inOrg(login, org, "tenants.addBrand", { name: "  " });
    expect([blank.status, blank.body.error.message]).toEqual([422, "Enter the name."]);
    expect(await namesIn(org)).toEqual([]);

    const { status, body } = await inOrg(login, org, "tenants.addBrand", {
      name: " Bloom Florist ",
    });
    const made = await namesIn(org);
    expect(made).toEqual([{ id: expect.any(String), name: "Bloom Florist", name_pending: false }]);
    const ids = { organizationId: org, brandId: made[0].id };
    expect([status, body]).toEqual([200, { ok: true, data: ids }]);
    expect(await brandsOf(login)).toEqual([]);

    // Sent on later calls, it is the one that opens.
    const next = await call("setup.loadConnectScreen", login, {}, ids.brandId, org);
    expect(next.body.data).toMatchObject({ hasBrand: true, nameFirst: false });
    const again = await call("tenants.addBrand", login, { name: "Second" }, undefined, org);
    // Full on this plan: said without the plan's name or a way to a bigger one.
    expect([again.status, again.body.error.message]).toEqual([
      422,
      "Harbour Group has no room for another brand.",
    ]);
    expect(await namesIn(org)).toHaveLength(1);
  });

  it("on your own, the name isn't asked first: it comes from the account", async () => {
    expect(await data("setup.loadConnectScreen", await signUp())).toMatchObject({
      hasBrand: false,
      nameFirst: false,
    });
  });

  it("only its Owners and Admins can, and nobody in an organization that isn't theirs", async () => {
    const login = await signUp();
    const org = await team(login, "member");
    const asked = await inOrg(login, org, "setup.loadConnectScreen");
    expect(asked.body.data).toMatchObject({ mayConnect: false, nameFirst: false });
    const no = await inOrg(login, org, "tenants.addBrand", { name: "Bloom" });
    expect([no.status, no.body.error.message]).toEqual([
      422,
      "Only Owners and Admins of Harbour Group can add brands.",
    ]);
    const stranger = await inOrg(await signUp(), org, "tenants.addBrand", { name: "Bloom" });
    expect([stranger.status, stranger.body.error.code]).toEqual([403, "brand_unavailable"]);
    expect(await namesIn(org)).toEqual([]);
  });

  it("without the organization it is for: refused in plain words, and nothing is made", async () => {
    const login = await signUp();
    const org = await team(login);
    const owner = await newOwner();
    for (const [who, open] of [
      [login, undefined],
      [owner, undefined],
      [owner, owner.brand],
    ] as const) {
      const { status, body } = await call("tenants.addBrand", who, { name: "Bloom" }, open);
      expect([status, body.error]).toEqual([
        422,
        {
          code: "action_error",
          message: "Choose the organization this business is for, then try again.",
        },
      ]);
    }
    expect(await namesIn(org)).toEqual([]);
    expect(await brandsOf(login)).toEqual([]);
    expect(await brandsOf(owner)).toHaveLength(1);
  });

  it("a name it has already: said in the app's own words", async () => {
    const login = await signUp();
    const org = await team(login);
    await onTeam(org);
    expect((await inOrg(login, org, "tenants.addBrand", { name: "Bloom Florist" })).status).toBe(
      200,
    );
    const again = await inOrg(login, org, "tenants.addBrand", { name: "bloom florist" });
    expect([again.status, again.body.error.message]).toEqual([
      422,
      "Harbour Group already has a brand called Bloom Florist. Use a different name.",
    ]);
    expect(await namesIn(org)).toHaveLength(1);
  });

  it("the website's form keeps its own words: no room on the plan, and a name it has", async () => {
    const { org, brand } = await browserOwner();
    const { data: own } = await must(
      db.from("organizations").update({ name: "Web Group" }).eq("id", org).select("name").single(),
    );
    expect(own!.name).toBe("Web Group");
    const send = (name: string) => {
      const form = new FormData();
      form.set("name", name);
      form.set("orgId", org);
      return addBrand({}, form);
    };
    expect(await send("Second")).toEqual({
      name: "Second",
      error:
        "Free includes 1 brand, and Web Group has them all. To add another business, upgrade to Team or above. See Your plan.",
    });
    await onTeam(org);
    expect(await send("web shop")).toEqual({
      name: "web shop",
      error:
        "Web Group already has a brand called Web Shop. Pick it from the brand menu, or use a different name.",
    });
    expect(await namesIn(org)).toMatchObject([{ id: brand }]);
  });
});

describe("connecting", () => {
  it("the first one makes the business, and comes back to the page the app understands", async () => {
    const owner = await signUp();
    const asked = vi.spyOn(getSocialProvider(), "getConnectUrl");
    const back = (platform: string) =>
      `http://localhost:3000/connect/done?app=1&platform=${platform}`;

    for (const platform of ["instagram", "tiktok"]) {
      const started = await data("accounts.startConnect", owner, { platform });
      expect(started).toEqual({ kind: "open", url: `${back(platform)}&mock_connect=1` });
    }
    const [brand, ...others] = await brandsOf(owner);
    expect(others).toEqual([]);
    expect(asked.mock.calls.map(([c]) => c)).toEqual(
      ["instagram", "tiktok"].map((platform) => ({
        platform,
        profileId: brand!.zernio_profile_id,
        redirectUrl: back(platform),
      })),
    );
    // No one-time sign-in is made for the way back.
    const { data: links } = await must(
      db.from("sign_in_handoffs").select("user_id").eq("user_id", owner.id),
    );
    expect(links).toEqual([]);
    expect((await triesOf(brand!.id))[0]).toEqual({
      platform: "instagram",
      mode: "app",
      outcome: null,
      error: null,
      origin_screen: null,
      first_account: true,
    });
  });

  it("the note comes first, as data, and is not a try yet", async () => {
    const owner = await newOwner();
    vi.spyOn(getSocialProvider(), "getIntegrationConnectUrl").mockResolvedValue({
      authUrl: "https://accounts.google.com/o/oauth2",
    });
    const platform = "googleanalytics";
    server.statuses.set(platform, "available");
    const note = await data("accounts.startConnect", owner, { platform });
    expect(note).toEqual({
      kind: "note",
      note: {
        platform: "Google",
        youllSee: "Choose an account to continue to Zernio",
        access: expect.stringContaining("Waggle reads your website visits."),
      },
    });
    expect(await triesOf(owner.brand)).toEqual([]);
    expect(await data("accounts.startConnect", owner, { platform, noteSeen: true })).toEqual({
      kind: "open",
      url: "https://accounts.google.com/o/oauth2",
    });
    expect(await triesOf(owner.brand)).toHaveLength(1);
  });

  it("closed halfway: Connect again, with the try to pick up, and another try works", async () => {
    const owner = await newOwner();
    await data("accounts.startConnect", owner, { platform: "tiktok" });
    expect((await data("setup.current", owner)).route).toBe("connect");
    const screen = await data("setup.loadConnectScreen", owner);
    expect(screen.unfinished).toMatchObject({ platform: "tiktok" });
    expect(screen.places.map((p: { platform: string }) => p.platform)).toContain("instagram");
    expect((await data("accounts.startConnect", owner, { platform: "tiktok" })).kind).toBe("open");
    expect(await triesOf(owner.brand)).toHaveLength(2);
  });

  it("came back with an error: the try says so, and Connect says why in plain words", async () => {
    const owner = await newOwner();
    await data("accounts.startConnect", owner, { platform: "tiktok" });
    const back = { platform: "tiktok", error: "oauth_denied" };
    await data("accounts.traceConnectReturn", owner, back);
    expect(await triesOf(owner.brand)).toMatchObject([
      { outcome: "failed", error: "oauth_denied" },
    ]);
    expect((await data("setup.loadConnectScreen", owner, back)).problem).toEqual({
      kind: "cancelled",
      platform: "tiktok",
    });
  });

  it("came back connected: found even when the platform's message never arrives", async () => {
    const owner = await newOwner();
    await data("accounts.startConnect", owner, { platform: "instagram" });
    const accounts = vi
      .spyOn(getSocialProvider(), "getAccountsHealth")
      .mockResolvedValue({ accounts: [], complete: true });
    const connecting = { connecting: "instagram" };
    expect(await data("setup.current", owner, connecting)).toEqual({
      route: "onboarding/setup",
      params: connecting,
      step: 1,
      orgId: owner.org,
      brandId: owner.brand,
    });
    expect((await data("setup.loadSetupScreen", owner, connecting)).kind).toBe("connecting");
    accounts.mockResolvedValue({
      accounts: [
        {
          accountId: `acc_${randomUUID()}`,
          platform: "instagram",
          username: "harbour",
          status: "healthy",
          needsReconnect: false,
          canPost: true,
          issues: [],
        },
      ],
      complete: true,
    });
    await must(db.from("tenants").update({ accounts_reconciled_at: null }).eq("id", owner.brand));
    expect(await data("setup.current", owner, connecting)).toEqual({
      route: "onboarding/setup",
      params: {},
      step: 2,
      orgId: owner.org,
      brandId: owner.brand,
    });
    expect(await triesOf(owner.brand)).toMatchObject([{ outcome: "connected" }]);
    expect(["starting", "results"]).toContain((await data("setup.loadSetupScreen", owner)).kind);
  });

  it("the plan's accounts all in use: said without a link to pay", async () => {
    const owner = await newOwner();
    await connect(owner.brand);
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_integration_never_used");
    const full = await data("accounts.startConnect", owner, { platform: "tiktok" });
    expect(full).toEqual({ kind: "upgrade" });

    // On a paid plan the website names what an extra account costs. The app only says it's full.
    await must(
      db.from("org_billing").insert({
        organization_id: owner.org,
        stripe_customer_id: `cus_it_${randomUUID()}`,
        stripe_subscription_id: `sub_it_${randomUUID()}`,
        plan: "solo",
        status: "active",
        trial_days: 30,
      }),
    );
    for (const platform of ["youtube", "linkedin", "threads", "pinterest", "reddit", "bluesky"]) {
      await connect(owner.brand, platform);
    }
    const paid = await call("accounts.startConnect", owner, { platform: "tiktok" });
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    expect([paid.status, paid.body.error.message]).toEqual([
      422,
      "Your plan's connected accounts are all in use, so TikTok can't be added.",
    ]);
  });

  it("X's note says it is paid by use, without its prices", async () => {
    server.statuses.set("twitter", "available");
    const owner = await newOwner();
    const { kind, note } = await data("accounts.startConnect", owner, { platform: "twitter" });
    expect([kind, note.platform]).toEqual(["note", "X"]);
    expect(note.access).toContain("X charges for what is used.");
    expect(JSON.stringify(note)).not.toMatch(/\$|costs/);
  });

  const NO_FACEBOOK =
    "Facebook can't be connected in the app yet. Connect it on the Waggle website.";

  it("Facebook is refused before anything is made, asked for or recorded", async () => {
    const social = getSocialProvider();
    const asked = [vi.spyOn(social, "getConnectUrl"), vi.spyOn(social, "createProfile")];
    const fresh = await signUp();
    const owner = await newOwner();
    const audit = async () =>
      (await must(db.from("audit_log").select("id").eq("tenant_id", owner.brand))).data!.length;
    const before = await audit();
    for (const who of [fresh, owner]) {
      for (const input of [{ platform: "facebook" }, { platform: "facebook", noteSeen: true }]) {
        const { status, body } = await call("accounts.startConnect", who, input);
        expect([status, body.error.message]).toEqual([422, NO_FACEBOOK]);
      }
    }
    expect(await brandsOf(fresh)).toEqual([]);
    expect(await triesOf(owner.brand)).toEqual([]);
    expect(await audit()).toBe(before);
    for (const spy of asked) expect(spy).not.toHaveBeenCalled();
  });

  it("and every screen that offers platforms says so, and suggests another", async () => {
    const owner = await newOwner();
    const said = (places: { platform: string; notInApp: string | null }[]) =>
      Object.fromEntries(places.map((p) => [p.platform, p.notInApp]));
    const screen = await data("setup.loadConnectScreen", owner);
    expect(said(screen.places)).toMatchObject({ facebook: NO_FACEBOOK, instagram: null });
    expect(screen.suggested).toBe("instagram");

    await connect(owner.brand, "instagram");
    const next = await data("setup.loadNextAccount", owner, { connect: "facebook" });
    expect(said(next.places)).toMatchObject({ facebook: NO_FACEBOOK });
    expect(next.suggested).toBe("tiktok");
    const answer = await data("setup.loadDmsAnswer", owner);
    expect(answer.next).toMatchObject({ platform: "tiktok" });
    expect(said(answer.others)).toMatchObject({ facebook: NO_FACEBOOK });
    expect(said((await data("setup.loadMissedAnswer", owner)).more)).toMatchObject({
      facebook: NO_FACEBOOK,
    });
  });

  it("Finish on my computer: emailed to their own address, 3 an hour, then said in words", async () => {
    const fresh = await signUp();
    const owner = await newOwner();
    const member = await teammate(owner);
    const { email } = (await db.auth.admin.getUserById(fresh.id)).data.user!;
    const facebook = { platform: "facebook" };
    const sent = { ok: true, email };
    // Before any try: the first business is made for it, as on Connect.
    expect(await data("setup.sendFinishLinkFromConnect", fresh, facebook)).toEqual(sent);
    expect(await brandsOf(fresh)).toHaveLength(1);
    expect(await data("accounts.sendFinishLink", fresh, facebook)).toEqual(sent);
    expect(await data("accounts.sendFinishLink", fresh, facebook)).toEqual(sent);
    const said = async (name: string, login: Login, open?: string) => {
      const { status, body } = await call(name, login, facebook, open);
      return [status, body.error?.message];
    };
    const limit = [422, "That's a few links in an hour. Try again later."];
    expect(await said("accounts.sendFinishLink", fresh)).toEqual(limit);
    expect(await said("setup.sendFinishLinkFromConnect", fresh)).toEqual(limit);
    expect(await said("accounts.sendFinishLink", member, owner.brand)).toEqual([
      422,
      "Couldn't send it. Please try again.",
    ]);
  });

  it("a browser's Facebook connect still goes to our own Page picker", async () => {
    const { brand } = await browserOwner();
    const asked = vi.spyOn(getSocialProvider(), "getConnectUrl");
    expect((await startConnect("facebook", "here", "/connect")).kind).toBe("go");
    const [sent] = asked.mock.calls[0]!;
    expect(sent).toMatchObject({ platform: "facebook", headless: true });
    const back = new URL(sent.redirectUrl);
    expect(back.pathname).toBe("/connect/back");
    expect(back.searchParams.get("to")).toMatch(/^\/connect\/facebook\/return\?via=here/);
    expect(await triesOf(brand)).toMatchObject([
      { platform: "facebook", mode: "here", origin_screen: "setup_connect" },
    ]);
  });
});

describe("Your day with Waggle", () => {
  it("photos go up with the links given, then are read", async () => {
    const owner = await signUp();
    const opened = await data("day.loadDayPage", owner);
    expect(opened.initial.things).toEqual([]);

    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
    const files = [{ name: "menu.png", type: "image/png", size: png.length }];
    const added = await data("day.addFiles", owner, { kind: "photos", files });
    expect(added).toEqual({
      ok: true,
      id: expect.any(String),
      uploads: [{ path: expect.stringMatching(/\.png$/), token: expect.any(String) }],
    });
    const [link] = added.uploads;
    await must(
      anonClient()
        .storage.from("day-files")
        .uploadToSignedUrl(link.path, link.token, new Blob([png], { type: "image/png" })),
    );
    expect(await data("day.filesUploaded", owner, { id: added.id })).toEqual({ ok: true });
    expect((await data("day.loadDay", owner)).things).toMatchObject([
      { id: added.id, kind: "photos", state: "reading" },
    ]);
    await afterwards();
    const [thing] = (await data("day.loadDay", owner)).things;
    expect(["read", "failed"]).toContain(thing.state);
    expect(await data("day.removeThing", owner, { id: added.id })).toEqual({ ok: true });
  });
});

describe("what the screens show", () => {
  it("the next posts, with their times on the phone's clock and no price or way to pay", async () => {
    const owner = await newOwner();
    await connect(owner.brand, "facebook");
    const written = await data("setup.writeNextPostsAction", owner);
    expect(written.posts).toHaveLength(3);
    const { data: rows } = await must(
      db.from("setup_post_ideas").select("time_zone").eq("tenant_id", owner.brand),
    );
    expect(rows!.map((r) => r.time_zone)).toEqual(Array(3).fill("Asia/Manila"));
    const screen = await data("setup.loadNextPosts", owner);
    expect(screen).toMatchObject({
      noCard: true,
      posts: written.posts,
      schedule: written.schedule,
    });
    expect(screen).not.toHaveProperty("offer");
    expect(screen).not.toHaveProperty("priceLine");
    const unpaid = await call("setup.scheduleNextPostsNow", owner);
    expect([unpaid.status, unpaid.body.error.message]).toEqual([
      422,
      "These can't be scheduled. Post them one at a time.",
    ]);
  });

  it("the month's AI used up is said without selling more", async () => {
    const owner = await newOwner();
    await connect(owner.brand, "facebook");
    await must(
      db.from("ai_usage").insert({
        tenant_id: owner.brand,
        purpose: "draft",
        provider: "openrouter",
        model: "test",
        cost_usd: 10_000,
      }),
    );
    const { status, body } = await call("setup.writeNextPostsAction", owner);
    expect([status, body.error.message]).toEqual([
      422,
      "This month’s AI allowance is used up, so Worker Bee can’t write your posts. It’s back next month.",
    ]);
  });

  it("a photo for the first post gets an upload link, within the platforms' size", async () => {
    const owner = await newOwner();
    const photo = { type: "image/jpeg", size: 400_000, platforms: ["instagram"] };
    expect(await data("publishing.preparePhotoUpload", owner, photo)).toEqual({
      uploadUrl: expect.stringMatching(/\.jpg$/),
      publicUrl: expect.stringMatching(/\.jpg$/),
    });
    const big = { ...photo, size: 2_000_000, platforms: ["instagram", "bluesky"] };
    const { status, body } = await call("publishing.preparePhotoUpload", owner, big);
    expect([status, body.error.message]).toEqual([422, "Use an image under 1 MB."]);
  });

  it("none of them carries a link to a plan or a checkout", async () => {
    const owner = await newOwner();
    const seen: Record<string, unknown> = {
      before: await data("setup.loadConnectScreen", owner),
      day: await data("day.loadDayPage", owner),
    };
    const account = await connect(owner.brand);
    await must(
      db.from("catch_ups").insert({
        tenant_id: owner.brand,
        social_account_id: account,
        platform: "instagram",
        stage: "done",
        read_at: new Date().toISOString(),
        finished_at: new Date().toISOString(),
      }),
    );
    for (const [name, input] of [
      ["setup.loadSetupScreen", {}],
      ["setup.loadSetupScreen", { screen: "chat" }],
      ["setup.loadReadingProgress", {}],
      ["setup.loadStrip", {}],
      ["setup.loadConnecting", { reconcile: true }],
      ["setup.loadDmsAnswer", {}],
      ["setup.loadFirstPost", {}],
      ["setup.loadNextPosts", {}],
      ["setup.loadWaitingPosts", {}],
      ["setup.loadScheduled", {}],
      ["setup.loadNextAccount", { connect: "facebook" }],
      ["setup.loadArrived", { platform: "instagram" }],
      ["setup.loadMissedReturn", {}],
      ["setup.loadMissedAnswer", {}],
      ["setup.loadNewPlatform", { platform: "instagram" }],
    ] as const) {
      seen[`${name} ${JSON.stringify(input)}`] = await data(name, owner, input);
    }
    expect(seen["setup.loadSetupScreen {}"]).toMatchObject({
      kind: "results",
      onFree: true,
      story: {
        more: expect.arrayContaining([
          expect.objectContaining({
            platform: "facebook",
            notInApp: expect.stringContaining("Connect it on the Waggle website."),
          }),
        ]),
      },
    });
    for (const [name, answer] of Object.entries(seen)) {
      const text = JSON.stringify(answer);
      expect([
        name,
        /connect-more|\/plan|checkout|upgrade=|stripe|[Uu]sd"|\$\d|add-on|planName|firstCharge|trialEnds/.exec(
          text,
        ),
      ]).toEqual([name, null]);
    }
  });

  it("are closed while the website's switch is off", async () => {
    vi.stubEnv("QUIET_PATH_ENABLED", "");
    const owner = await newOwner();
    await connect(owner.brand);
    for (const name of ["setup.loadNextPosts", "setup.loadFirstPost", "setup.loadDmsAnswer"]) {
      const { status, body } = await call(name, owner);
      expect([name, status, body.error.code]).toEqual([name, 404, "not_found"]);
    }
  });
});

describe("a teammate who can't", () => {
  it("is told so, or sent where the website sends them, and changes nothing", async () => {
    const owner = await newOwner();
    const member = await teammate(owner);
    const said = async (name: string, input: unknown = {}) => {
      const { status, body } = await call(name, member, input, owner.brand);
      return [status, body.error?.message ?? body.next?.route ?? body.data];
    };
    const no = "Your role here can't do that. Ask an Owner or Admin.";
    expect(await said("accounts.startConnect", { platform: "instagram" })).toEqual([
      422,
      "Only Owners and Admins can connect accounts.",
    ]);
    expect(await said("setup.loadSetupScreen")).toEqual([422, no]);
    expect(await said("setup.loadReadingProgress")).toEqual([200, null]);
    expect(await said("setup.saveVoice", { tone: "Warm", examples: [] })).toEqual([
      400,
      expect.any(String),
    ]);
    expect(await said("setup.loadConnectScreen")).toEqual([200, "tabs/today"]);
    expect(await said("day.loadDayPage")).toEqual([200, "connect"]);
    expect(await said("day.addTyped", { text: "We sell coffee" })).toEqual([200, "connect"]);
    expect(await triesOf(owner.brand)).toEqual([]);
    const { data: things } = await must(
      db.from("day_things").select("id").eq("tenant_id", owner.brand),
    );
    expect(things).toEqual([]);
  });
});

describe("what else the screens use", () => {
  const actionsOf = async (brand: string) =>
    (
      await must(db.from("audit_log").select("action").eq("tenant_id", brand).order("created_at"))
    ).data!.map((a) => a.action);

  it("the reading screen's questions: is this you, and the website", async () => {
    const owner = await newOwner();
    const member = await teammate(owner);
    await must(
      db
        .from("business_listings")
        .insert({ tenant_id: owner.brand, state: "asking", candidates: [] }),
    );
    const wrong = { answer: "yes", placeId: "someone_elses" };
    expect((await call("knowledge-base.answerListingAction", owner, wrong)).status).toBe(422);
    const notMe = { answer: "not_me" };
    const no = await call("knowledge-base.answerListingAction", member, notMe, owner.brand);
    expect(no.status).toBe(422);
    expect(await data("knowledge-base.answerListingAction", owner, notMe)).toEqual({ ok: true });
    expect(
      await data("knowledge-base.searchAgainAction", owner, { name: "Harbour Bean", city: "" }),
    ).toEqual({ ok: true, found: expect.any(Boolean) });

    const bad = await call("knowledge-base.addWebsiteAction", owner, { url: "not a site" });
    expect([bad.status, bad.body.error.message]).toEqual([
      422,
      "Waggle can't open that address. Check it and try again.",
    ]);
    const site = { url: "harbourbean.com" };
    expect(await data("knowledge-base.addWebsiteAction", owner, site)).toEqual({ ok: true });
    // Read after the answer (not here: it would open the site).
    expect(server.later).toHaveLength(1);
    expect(await data("knowledge-base.noWebsiteAction", owner)).toEqual({ ok: true });
    expect(await actionsOf(owner.brand)).toEqual(
      expect.arrayContaining(["listing_not_me", "listing_searched_again"]),
    );
  });

  it("what Waggle can do on its own: switched on, or not now", async () => {
    const owner = await newOwner();
    await must(
      db
        .from("tenants")
        .update({ zernio_profile_id: `prof_${randomUUID()}` })
        .eq("id", owner.brand),
    );
    const id = await connect(owner.brand);
    const { data: account } = await must(
      db.from("social_accounts").select("zernio_account_id").eq("id", id).single(),
    );
    const made = vi.spyOn(getSocialProvider(), "createCommentAutomation");
    const on = {
      decision: "on",
      accountId: account!.zernio_account_id,
      picks: [{ kind: "menu", message: "Here is our menu" }],
    };
    const name = "automations.decideSuggestionsAction";
    const foreign = await call(name, owner, { ...on, accountId: "acc_someone_else" });
    expect([foreign.status, made.mock.calls.length]).toEqual([422, 0]);
    expect(await data(name, owner, on)).toEqual({ ok: true, on: 1 });
    expect(made).toHaveBeenCalledTimes(1);
    expect(await data(name, owner, { ...on, decision: "not_now", picks: [] })).toEqual({
      ok: true,
      on: 0,
    });
  });

  it("the owner's own reply goes through the normal send", async () => {
    const owner = await newOwner();
    const account = await connect(owner.brand);
    const { data: item } = await must(
      db
        .from("inbound_items")
        .insert({
          tenant_id: owner.brand,
          social_account_id: account,
          kind: "comment",
          zernio_comment_id: randomUUID(),
          zernio_post_id: "post_1",
          text: "Do you cater?",
          status: "escalated",
          category: "faq",
          received_at: new Date().toISOString(),
        })
        .select("id")
        .single(),
    );
    const reply = { itemId: item!.id, body: "We do, message us!" };
    const stranger = await newOwner();
    expect((await call("approvals.ownerReplyAction", stranger, reply)).status).toBe(422);
    expect(await data("approvals.ownerReplyAction", owner, reply)).toEqual({
      sent: { at: expect.any(String) },
    });
    // Sent once the undo window has passed, not now.
    expect(server.later).toHaveLength(1);
    expect((await call("approvals.ownerReplyAction", owner, { ...reply, body: " " })).status).toBe(
      422,
    );
  });

  it("feedback is kept with the business only when it is theirs", async () => {
    const owner = await newOwner();
    const stranger = await newOwner();
    const note = { message: "Love the bee", type: "love", path: "/setup" };
    const sent = await data("feedback.sendFeedback", owner, note, owner.brand);
    expect(sent.sentAt).toEqual(expect.any(Number));
    await data("feedback.sendFeedback", owner, { message: "Hello" }, stranger.brand);
    const { data: rows } = await must(
      db
        .from("feedback")
        .select("message, type, tenant_id, contact_ok")
        .eq("user_id", owner.id)
        .order("created_at"),
    );
    expect(rows).toEqual([
      { message: "Love the bee", type: "love", tenant_id: owner.brand, contact_ok: false },
      { message: "Hello", type: null, tenant_id: null, contact_ok: false },
    ]);
    const empty = await call("feedback.sendFeedback", owner, { message: " " });
    expect([empty.status, empty.body.error.message]).toEqual([422, "Write a few words first."]);
  });

  it("an invite is answered by the person it is for, whatever business they have open", async () => {
    const host = await newOwner();
    const guest = await newOwner();
    const other = await newOwner();
    const emailOf = async (login: Login) =>
      (await db.auth.admin.getUserById(login.id)).data.user!.email!;
    const invite = async () =>
      (
        await must(
          db
            .from("organization_invites")
            .insert({
              organization_id: host.org,
              email: await emailOf(guest),
              role: "member",
              all_brands: true,
              token_hash: randomUUID(),
              invited_by: host.id,
              expires_at: new Date(Date.now() + 86_400_000).toISOString(),
            })
            .select("id")
            .single(),
        )
      ).data!.id;
    const membersOf = async (org: string) =>
      (
        await must(db.from("organization_members").select("user_id").eq("organization_id", org))
      ).data!.map((m) => m.user_id);
    const answer = (login: Owner, inviteId: string, intent: string) =>
      call("orgs.respondToInvite", login, { inviteId, intent }, login.brand);
    const open = (login: Owner) => data("orgs.loadPendingInvites", login, {}, login.brand);

    const declined = await invite();
    // Someone else's: not listed, not joined, not declined.
    expect(await open(other)).toEqual({ invites: [] });
    for (const intent of ["join", "decline"]) {
      expect((await answer(other, declined, intent)).body.next).toEqual({
        route: "connect",
        params: {},
      });
    }
    expect(await membersOf(host.org)).toEqual([host.id]);
    const listed = { id: declined, orgName: expect.any(String), organizationId: host.org };
    expect(await open(guest)).toEqual({ invites: [listed] });

    expect((await answer(guest, declined, "decline")).body.next.route).toBe("connect");
    expect(await open(guest)).toEqual({ invites: [] });
    const accepted = await invite();
    expect((await answer(guest, accepted, "join")).body.next.route).toBe("tabs/inbox");
    expect((await membersOf(host.org)).toSorted()).toEqual([host.id, guest.id].toSorted());
    expect(
      (await call("orgs.respondToInvite", null, { inviteId: accepted, intent: "join" })).status,
    ).toBe(401);
  });
});
