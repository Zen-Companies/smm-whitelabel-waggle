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
import { getSocialProvider } from "@/lib/social";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// Signing up and onboarding from the phone app, through the real endpoint with real local logins.
// The social platforms are the mock. Only what a running Next server provides is a stand-in:
// cookies, headers, the page cache, and after(), whose work runs when a test asks (afterwards).
const server = vi.hoisted(() => ({ later: [] as (() => unknown)[], cookieWrites: 0 }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "user-agent": "Waggle/1.0 (iPhone)" }),
  cookies: async () => ({
    get: () => undefined,
    getAll: () => [],
    has: () => false,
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
}));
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
) {
  const response = await POST(
    new Request(`http://localhost:3000/api/mobile/v1/${action}`, {
      method: "POST",
      headers: {
        ...(login ? { authorization: `Bearer ${login.token}` } : {}),
        ...(open ? { "x-waggle-brand": open } : {}),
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
    expect(await data("setup.current", me)).toEqual({ route: "connect", params: {}, step: 1 });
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

describe("connecting", () => {
  it("the first one makes the business, and comes back to the page the app understands", async () => {
    const owner = await signUp();
    const asked = vi.spyOn(getSocialProvider(), "getConnectUrl");
    const back = (platform: string) =>
      `http://localhost:3000/connect/done?app=1&platform=${platform}`;

    for (const platform of ["instagram", "facebook", "tiktok"]) {
      const started = await data("accounts.startConnect", owner, { platform });
      expect(started).toEqual({ kind: "open", url: `${back(platform)}&mock_connect=1` });
    }
    const [brand, ...others] = await brandsOf(owner);
    expect(others).toEqual([]);
    // The platform's own Page picker for Facebook: Waggle's needs a login in that window.
    expect(asked.mock.calls.map(([c]) => c)).toEqual(
      ["instagram", "facebook", "tiktok"].map((platform) => ({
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
    });
    expect(await triesOf(owner.brand)).toMatchObject([{ outcome: "connected" }]);
    expect(["starting", "results"]).toContain((await data("setup.loadSetupScreen", owner)).kind);
  });

  it("the plan's accounts all in use: said without a link to pay", async () => {
    const owner = await newOwner();
    await connect(owner.brand);
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_integration_never_used");
    const full = await data("accounts.startConnect", owner, { platform: "tiktok" });
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    expect(full).toEqual({ kind: "upgrade" });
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
      ["setup.loadMissedAnswer", {}],
      ["setup.loadNewPlatform", { platform: "instagram" }],
    ] as const) {
      seen[`${name} ${JSON.stringify(input)}`] = await data(name, owner, input);
    }
    expect(seen["setup.loadSetupScreen {}"]).toMatchObject({ kind: "results", onFree: true });
    for (const [name, answer] of Object.entries(seen)) {
      const text = JSON.stringify(answer);
      expect([name, /connect-more|\/plan|checkout|upgrade=|stripe|[Uu]sd"/.exec(text)]).toEqual([
        name,
        null,
      ]);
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
