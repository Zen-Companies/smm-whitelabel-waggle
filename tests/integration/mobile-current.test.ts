import { randomUUID } from "node:crypto";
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
import * as Sentry from "@sentry/nextjs";
import { POST } from "@/app/api/mobile/v1/[action]/route";
import { markOnboardingDone } from "@/lib/setup/onboarding";
import { getSocialProvider } from "@/lib/social";
import type { TablesUpdate } from "@/lib/supabase/database.types";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// setup.current: the screen the phone app opens, through the real endpoint with real local logins.
// It must name the place a person ends up after opening /today on the website (the gates in the
// dashboard's and setup's layouts). Only what a running Next server provides is a stand-in.
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => undefined,
    getAll: () => [],
    set: () => {},
    delete: () => {},
  }),
}));

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

const db = serviceClient();
const userIds: string[] = [];
const orgIds: string[] = [];
const tenantIds: string[] = [];
const DAY_MS = 86_400_000;

interface Login {
  id: string;
  token: string;
  /** Their personal organization, made at sign-up. */
  org: string;
}
interface Owner extends Login {
  brand: string;
}

async function must<T extends { error: unknown }>(work: PromiseLike<T>): Promise<T> {
  const result = await work;
  if (result.error) throw result.error;
  return result;
}

async function signUp({ phone = true, freePlan = true } = {}): Promise<Login> {
  const { data } = await must(
    anonClient().auth.signUp({ email: uniqueEmail(), password: "password123" }),
  );
  const id = data.user!.id;
  userIds.push(id);
  await must(db.from("beta_access").upsert({ user_id: id, via: "existing" }));
  if (phone) await must(db.from("user_contact").insert({ user_id: id, phone: "+15550100123" }));
  const { data: org } = await must(db.rpc("create_personal_org", { p_user: id }));
  orgIds.push(org!);
  await must(db.from("organizations").update({ free_plan: freePlan }).eq("id", org!));
  return { id, token: data.session!.access_token, org: org! };
}

async function addBrand(login: Login, name = "Harbour Bean"): Promise<string> {
  const { data } = await must(
    db.rpc("create_brand_in_org", { p_org: login.org, p_actor: login.id, p_name: name }),
  );
  tenantIds.push(data![0].tenant_id);
  return data![0].tenant_id;
}

async function newOwner(options: Parameters<typeof signUp>[0] = {}): Promise<Owner> {
  const login = await signUp(options);
  return { ...login, brand: await addBrand(login) };
}

const connect = (tenantId: string) =>
  must(
    db.from("social_accounts").insert({
      tenant_id: tenantId,
      zernio_account_id: `acc_${randomUUID()}`,
      platform: "instagram",
    }),
  );

const change = (tenantId: string, values: TablesUpdate<"tenants">) =>
  must(db.from("tenants").update(values).eq("id", tenantId));

const close = (tenantId: string) =>
  change(tenantId, {
    offboarded_at: new Date().toISOString(),
    purge_after: new Date(Date.now() + DAY_MS).toISOString(),
  });

const showSomething = (tenantId: string) =>
  must(
    db.from("day_things").insert({
      tenant_id: tenantId,
      kind: "words",
      label: "We sell coffee",
      state: "read",
    }),
  );

const bill = (org: string, values: Record<string, string | null>) =>
  must(
    db.from("org_billing").insert({
      organization_id: org,
      stripe_customer_id: `cus_it_${randomUUID()}`,
      stripe_subscription_id: `sub_it_${randomUUID()}`,
      plan: "solo",
      trial_days: 30,
      ...values,
    }),
  );

/** A teammate with a role in the owner's organization and business. */
async function teammate(owner: Owner, role: "admin" | "member"): Promise<Login> {
  const login = await signUp();
  await must(
    db
      .from("organization_members")
      .insert({ organization_id: owner.org, user_id: login.id, role, all_brands: true }),
  );
  await must(
    db
      .from("tenant_members")
      .upsert(
        { tenant_id: owner.brand, user_id: login.id, role },
        { onConflict: "tenant_id,user_id" },
      ),
  );
  return login;
}

async function ask(
  login: Login,
  { open, org, input = {} }: { open?: string; org?: string; input?: unknown } = {},
) {
  const response = await POST(
    new Request("http://localhost:3000/api/mobile/v1/setup.current", {
      method: "POST",
      headers: {
        authorization: `Bearer ${login.token}`,
        ...(org ? { "x-waggle-org": org } : {}),
        ...(open ? { "x-waggle-brand": open } : {}),
      },
      body: JSON.stringify(input),
    }),
    { params: Promise.resolve({ action: "setup.current" }) },
  );
  return { status: response.status, body: await response.json() };
}

/** The organization and business setup.current opened: null when none was. */
type Opened = { orgId: string | null; brandId: string | null };
const NONE: Opened = { orgId: null, brandId: null };
/** The owner's own organization and business. */
const own = (owner: Owner): Opened => ({ orgId: owner.org, brandId: owner.brand });
/** An organization with no business open in it. */
const orgOnly = (login: Login): Opened => ({ orgId: login.org, brandId: null });

const screen = (
  route: string,
  step: number | null,
  opened: Opened,
  params: Record<string, string> = {},
) => ({
  status: 200,
  body: { ok: true, data: { route, params, step, ...opened } },
});
const today = (opened: Opened) => screen("tabs/today", null, opened);
const plan = (opened: Opened) => screen("plan-needed", null, opened);

beforeAll(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", inject("supabaseUrl"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", inject("supabaseAnonKey"));
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", inject("supabaseServiceKey"));
  vi.stubEnv("SOCIAL_PROVIDER_MODE", "mock");
  vi.stubEnv("APP_URL", "http://localhost:3000");
  // A key, so the plan check is on. Nothing is ever sent to Stripe here.
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_integration_never_used");
});
beforeEach(() => {
  vi.stubEnv("QUIET_PATH_ENABLED", "true");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(Sentry.captureException).mockClear();
});

afterAll(async () => {
  for (const id of tenantIds) await db.from("tenants").delete().eq("id", id);
  for (const id of orgIds) await db.from("organizations").delete().eq("id", id);
  for (const id of userIds) await db.auth.admin.deleteUser(id);
  vi.unstubAllEnvs();
});

describe("phone", () => {
  it("a new owner without a number gives it first, before anything else", async () => {
    const owner = await newOwner({ phone: false, freePlan: false });
    expect(await ask(owner)).toEqual(screen("phone", null, NONE));
    await close(owner.brand);
    expect(await ask(owner, { open: owner.brand })).toEqual(screen("phone", null, NONE));
  });
});

describe("connect", () => {
  it("no business yet", async () => {
    const login = await signUp();
    expect(await ask(login)).toEqual(screen("connect", 1, orgOnly(login)));
  });

  it("a business with nothing connected", async () => {
    const owner = await newOwner();
    expect(await ask(owner, { open: owner.brand, org: owner.org })).toEqual(
      screen("connect", 1, own(owner)),
    );
  });

  it("day: only once this business was shown something, and only while nothing is connected", async () => {
    const owner = await newOwner();
    const other = await addBrand(owner, "Bloom Florist");
    await showSomething(owner.brand);
    expect(await ask(owner, { open: owner.brand })).toEqual(
      screen("connect", 1, own(owner), { day: "1" }),
    );
    expect(await ask(owner, { open: other })).toEqual(
      screen("connect", 1, { orgId: owner.org, brandId: other }),
    );
    await connect(owner.brand);
    expect(await ask(owner, { open: owner.brand })).toEqual(
      screen("onboarding/setup", 2, own(owner)),
    );
  });

  it("day is left out when it can't be looked up: Connect still opens, and we hear of it", async () => {
    const owner = await newOwner();
    await showSomething(owner.brand);
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      new URL(input instanceof Request ? input.url : input).pathname.endsWith("/day_things")
        ? Promise.resolve(Response.json({ message: "down" }, { status: 500 }))
        : real(input, init),
    );
    try {
      expect(await ask(owner)).toEqual(screen("connect", 1, own(owner)));
    } finally {
      vi.stubGlobal("fetch", real);
    }
    expect(vi.mocked(Sentry.captureException).mock.calls).toEqual([
      [expect.any(Error), { extra: { tenantId: owner.brand, step: "mobile_day_hint" } }],
    ]);
  });
});

describe("onboarding/setup", () => {
  it("connected and mid-setup, with the step they reached", async () => {
    const owner = await newOwner();
    await connect(owner.brand);
    expect(await ask(owner)).toEqual(screen("onboarding/setup", 2, own(owner)));
    await change(owner.brand, { setup_screen: "chat" });
    expect(await ask(owner)).toEqual(screen("onboarding/setup", 3, own(owner)));
  });

  it("an account connecting right now, as the website's ?connecting=", async () => {
    const owner = await newOwner();
    expect(await ask(owner, { input: { connecting: "instagram" } })).toEqual(
      screen("onboarding/setup", 1, own(owner), { connecting: "instagram" }),
    );
    await connect(owner.brand);
    expect(await ask(owner, { input: { connecting: "instagram" } })).toEqual(
      screen("onboarding/setup", 2, own(owner)),
    );
  });
});

describe("a sign-in finished in the platform's own app", () => {
  it("is found when the app asks, as when Connect opens on the website", async () => {
    const owner = await newOwner();
    const profile = `prof_${randomUUID()}`;
    await change(owner.brand, { zernio_profile_id: profile });
    const health = vi.spyOn(getSocialProvider(), "getAccountsHealth").mockResolvedValue({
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
    expect(await ask(owner)).toEqual(screen("connect", 1, own(owner)));
    expect(health).not.toHaveBeenCalled();
    await must(
      db.from("connect_attempts").insert({ tenant_id: owner.brand, platform: "instagram" }),
    );
    expect(await ask(owner)).toEqual(screen("onboarding/setup", 2, own(owner)));
    expect(health.mock.calls).toEqual([[{ profileId: profile }]]);
  });
});

describe("plan-needed", () => {
  it("an organization that never started its free month", async () => {
    const owner = await newOwner({ freePlan: false });
    expect(await ask(owner)).toEqual(plan(own(owner)));
    const login = await signUp({ freePlan: false });
    expect(await ask(login)).toEqual(plan(orgOnly(login)));
  });

  it("a free month that ended unpaid, for the owner and the team, in onboarding or after", async () => {
    const owner = await newOwner({ freePlan: false });
    await bill(owner.org, {
      status: "canceled",
      trial_ends_at: new Date(Date.now() - DAY_MS).toISOString(),
    });
    const member = await teammate(owner, "member");
    expect(await ask(owner)).toEqual(plan(own(owner)));
    expect(await ask(member, { open: owner.brand })).toEqual(plan(own(owner)));
    await markOnboardingDone(db, { tenantId: owner.brand, how: "first_win", userId: null });
    expect(await ask(owner)).toEqual(plan(own(owner)));
  });

  it("not while the free month runs", async () => {
    const owner = await newOwner({ freePlan: false });
    await bill(owner.org, {
      status: "trialing",
      trial_ends_at: new Date(Date.now() + DAY_MS).toISOString(),
    });
    expect(await ask(owner)).toEqual(screen("connect", 1, own(owner)));
  });
});

describe("brand-closed", () => {
  it("the business the app has open was closed, also with another one open to them", async () => {
    const owner = await newOwner();
    await close(owner.brand);
    expect(await ask(owner, { open: owner.brand, org: owner.org })).toEqual(
      screen("brand-closed", null, NONE),
    );
    expect(await ask(owner)).toEqual(screen("brand-closed", null, NONE));
    const other = await addBrand(owner, "Bloom Florist");
    expect(await ask(owner, { open: owner.brand })).toEqual(screen("brand-closed", null, NONE));
    expect(await ask(owner, { open: other })).toEqual(
      screen("connect", 1, { orgId: owner.org, brandId: other }),
    );
  });

  it("someone else's business, closed or not, answers like one that doesn't exist", async () => {
    const owner = await newOwner();
    const stranger = await newOwner();
    const closed = await addBrand(stranger, "Old Shop");
    await close(closed);
    const unknown = await ask(owner, { open: randomUUID() });
    expect([unknown.status, unknown.body.error.code]).toEqual([403, "brand_unavailable"]);
    expect(await ask(owner, { open: stranger.brand })).toEqual(unknown);
    expect(await ask(owner, { open: closed })).toEqual(unknown);
    expect(await ask(owner, { org: stranger.org })).toEqual(unknown);
  });
});

describe("tabs/today", () => {
  it("an owner through onboarding never goes back into it, whatever setup says", async () => {
    const owner = await newOwner();
    await connect(owner.brand);
    await markOnboardingDone(db, { tenantId: owner.brand, how: "finish_later", userId: null });
    expect(await ask(owner)).toEqual(today(own(owner)));
    await change(owner.brand, { setup_screen: "missed" });
    expect(await ask(owner, { input: { connecting: "facebook" } })).toEqual(today(own(owner)));
    await must(db.from("social_accounts").delete().eq("tenant_id", owner.brand));
    await showSomething(owner.brand);
    expect(await ask(owner)).toEqual(today(own(owner)));
  });

  it("a teammate isn't held in the owner's onboarding", async () => {
    const owner = await newOwner();
    for (const role of ["admin", "member"] as const) {
      const login = await teammate(owner, role);
      expect(await ask(login, { open: owner.brand })).toEqual(today(own(owner)));
    }
    expect(await ask(owner)).toEqual(screen("connect", 1, own(owner)));
  });

  it("Waggle's admins skip the phone, the plan and onboarding, but still need a business", async () => {
    const admin = await signUp({ phone: false, freePlan: false });
    await must(db.from("staff_members").insert({ user_id: admin.id, role: "admin" }));
    expect(await ask(admin)).toEqual(screen("connect", 1, orgOnly(admin)));
    const brand = await addBrand(admin);
    expect(await ask(admin)).toEqual(today({ orgId: admin.org, brandId: brand }));
    await must(db.from("staff_members").update({ role: "support" }).eq("user_id", admin.id));
    expect(await ask(admin)).toEqual(screen("phone", null, NONE));
  });
});

describe("QUIET_PATH_ENABLED off: nobody is held in onboarding", () => {
  beforeEach(() => {
    vi.stubEnv("QUIET_PATH_ENABLED", "");
  });

  it("mid-setup opens the app; Free with nothing connected still opens Connect", async () => {
    const owner = await newOwner();
    expect(await ask(owner)).toEqual(screen("connect", null, own(owner)));
    await connect(owner.brand);
    expect(await ask(owner)).toEqual(today(own(owner)));
  });

  it("so does one whose onboarding is done", async () => {
    const owner = await newOwner();
    await markOnboardingDone(db, { tenantId: owner.brand, how: "finish_later", userId: null });
    expect(await ask(owner)).toEqual(screen("connect", null, own(owner)));
  });
});

describe("the organization and business it opened", () => {
  it("are only ever the login's own, never another organization's", async () => {
    const owner = await newOwner();
    const other = await addBrand(owner, "Bloom Florist");
    const stranger = await newOwner();
    await connect(stranger.brand);
    const member = await teammate(owner, "member");
    const answers = [
      await ask(owner),
      await ask(owner, { open: other }),
      await ask(owner, { org: owner.org, open: owner.brand }),
      await ask(member),
      await ask(member, { open: owner.brand }),
      await ask(stranger),
    ];
    for (const [answer, login] of [
      [answers[0], owner],
      [answers[1], owner],
      [answers[2], owner],
      [answers[3], member],
      [answers[4], member],
      [answers[5], stranger],
    ] as const) {
      const { orgId, brandId } = answer.body.data;
      const { data: orgs } = await must(
        db.from("organization_members").select("organization_id").eq("user_id", login.id),
      );
      expect(orgs!.map((o) => o.organization_id)).toContain(orgId);
      if (brandId) {
        const { data: brand } = await must(
          db.from("tenants").select("organization_id").eq("id", brandId).single(),
        );
        expect(brand!.organization_id).toBe(orgId);
      }
    }
    // The owner's and the teammate's answers never name the stranger's; the stranger gets their own.
    expect(answers.slice(0, 5).map((a) => a.body.data.orgId)).not.toContain(stranger.org);
    expect(answers.slice(0, 5).map((a) => a.body.data.brandId)).not.toContain(stranger.brand);
    expect(answers[5].body.data).toMatchObject(own(stranger));
    expect(answers[1].body.data).toMatchObject({ orgId: owner.org, brandId: other });
    expect(answers[4].body.data).toMatchObject({ orgId: owner.org, brandId: owner.brand });

    // Naming someone else's opens nothing: refused, with no ids at all.
    for (const asked of [{ open: stranger.brand }, { org: stranger.org }]) {
      const refused = await ask(owner, asked);
      expect(refused.status).toBe(403);
      expect(refused.body).not.toHaveProperty("data");
    }
  });
});

describe("it only reads", () => {
  it("leaves the business as it was and counts as a visit", async () => {
    const owner = await newOwner();
    await connect(owner.brand);
    const state = async () => [
      (await must(db.from("tenants").select("*").eq("id", owner.brand).single())).data,
      (await must(db.from("audit_log").select("id").eq("tenant_id", owner.brand).order("id"))).data,
      (await must(db.from("journey_steps").select("*").eq("user_id", owner.id))).data,
    ];
    const before = await state();
    await ask(owner);
    expect(await state()).toEqual(before);
    const { data } = await db.from("user_activity").select("user_id").eq("user_id", owner.id);
    expect(data).toHaveLength(1);
  });
});
