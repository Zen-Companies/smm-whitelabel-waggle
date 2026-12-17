// As the Next server starts: after() and the stores below need it. Must stay first.
import "next/dist/server/node-environment-baseline";
import { AfterContext } from "next/dist/server/after/after-context";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";
import { after } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from "vitest";
import { openBrand, openBrandOrgId, getOpenOrg, getCurrentTenant } from "@/features/tenants";
import { listMyOrgs, setOrgCookie } from "@/features/orgs";
import { signOut } from "@/features/tenants/actions";
import { deleteLogin } from "@/features/account/actions";
import { BrandUnavailable, runAsMobile } from "@/lib/mobile/context";
import { createServerSupabase, getCurrentUser } from "@/lib/supabase/server";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// The phone app runs the website's own code as the login in its token, with the organization and
// brand it names (src/lib/mobile/context.ts). The browser's cookies and headers are stand-ins
// here; Supabase Auth and RLS are the real local ones.
const browser = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  headers: new Headers(),
  cookieWrites: [] as string[],
  connections: 0,
}));
vi.mock("next/headers", () => ({
  headers: async () => browser.headers,
  cookies: async () => ({
    get: (name: string) =>
      browser.cookies.has(name) ? { name, value: browser.cookies.get(name)! } : undefined,
    getAll: () => [...browser.cookies].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => {
      browser.cookieWrites.push(name);
      browser.cookies.set(name, value);
    },
    delete: (name: string) => {
      browser.cookieWrites.push(name);
      browser.cookies.delete(name);
    },
  }),
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {
    browser.connections += 1;
  },
}));

const db = serviceClient();
const userIds: string[] = [];
const tenantIds: string[] = [];
const orgIds: string[] = [];

interface Login {
  id: string;
  email: string;
  token: string;
}
const PASSWORD = "password123";
let owner: Login;
let stranger: Login;
let group: string; // the owner's shared organization, with one brand (roastery)
let harbour: string;
let bloom: string;
let roastery: string;
let closedBrand: string;
let strangerBrand: string;

async function signUp(): Promise<Login> {
  const email = uniqueEmail();
  const { data, error } = await anonClient().auth.signUp({ email, password: PASSWORD });
  if (error) throw error;
  const id = data.user!.id;
  userIds.push(id);
  // Whether this local database asks for beta codes is not this test's business.
  await db.from("beta_access").upsert({ user_id: id, via: "existing" });
  return { id, email, token: data.session!.access_token };
}

async function newToken(login: Login): Promise<string> {
  const { data, error } = await anonClient().auth.signInWithPassword({
    email: login.email,
    password: PASSWORD,
  });
  if (error) throw error;
  return data.session.access_token;
}

async function brand(userId: string, name: string): Promise<string> {
  const { data, error } = await db.rpc("create_brand", { p_user_id: userId, p_name: name });
  if (error) throw error;
  tenantIds.push(data[0].tenant_id);
  return data[0].tenant_id;
}

/** Where a redirect() thrown by the work goes. */
async function redirectOf(work: Promise<unknown>): Promise<string> {
  const error = await work.then(
    (value) => {
      throw new Error(`no redirect, got ${JSON.stringify(value)}`);
    },
    (e: { digest?: string }) => e,
  );
  if (!error.digest?.startsWith("NEXT_REDIRECT")) throw error;
  return error.digest.split(";")[2];
}

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", inject("supabaseUrl"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", inject("supabaseAnonKey"));
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", inject("supabaseServiceKey"));

  owner = await signUp();
  stranger = await signUp();
  harbour = await brand(owner.id, "Harbour Bean");
  bloom = await brand(owner.id, "Bloom Florist");
  closedBrand = await brand(owner.id, "Old Shop");
  strangerBrand = await brand(stranger.id, "Stranger Shop");

  const { data: org, error } = await db.rpc("create_organization", {
    p_user: owner.id,
    p_name: "Roastery Group",
  });
  if (error) throw error;
  group = org;
  orgIds.push(group);
  const { data: made } = await db.rpc("create_brand_in_org", {
    p_org: group,
    p_actor: owner.id,
    p_name: "Roastery",
  });
  roastery = made![0].tenant_id;
  tenantIds.push(roastery);

  const { error: closing } = await db
    .from("tenants")
    .update({
      offboarded_at: new Date().toISOString(),
      purge_after: new Date(Date.now() + 86_400_000).toISOString(),
    })
    .eq("id", closedBrand);
  if (closing) throw closing;
});

afterAll(async () => {
  for (const id of tenantIds) await db.from("tenants").delete().eq("id", id);
  for (const id of orgIds) await db.from("organizations").delete().eq("id", id);
  for (const id of userIds) {
    await db.from("organizations").delete().eq("personal_of", id);
    await db.auth.admin.deleteUser(id);
  }
  vi.unstubAllEnvs();
});

beforeEach(() => {
  browser.cookies.clear();
  browser.headers = new Headers();
  browser.cookieWrites.length = 0;
  browser.connections = 0;
});

describe("the login comes from the phone's token", () => {
  it("getCurrentUser returns the token's user", async () => {
    const user = await runAsMobile({ token: owner.token }, () => getCurrentUser());
    expect(user.id).toBe(owner.id);
  });

  it("auth.getUser() with no argument checks the token with Supabase Auth", async () => {
    const [header, , signature] = owner.token.split(".");
    const claims = JSON.parse(Buffer.from(owner.token.split(".")[1], "base64url").toString());
    const forged = [
      header,
      Buffer.from(JSON.stringify({ ...claims, sub: stranger.id })).toString("base64url"),
      signature,
    ].join(".");
    for (const token of [forged, "not-a-token", ""]) {
      const user = await runAsMobile({ token }, async () => {
        const { data } = await (await createServerSupabase()).auth.getUser();
        return data.user;
      });
      expect(user).toBeNull();
      expect(await redirectOf(runAsMobile({ token }, () => getCurrentUser()))).toBe("/login");
    }
  });

  it("queries read as that user (RLS)", async () => {
    const names = await runAsMobile({ token: stranger.token }, async () => {
      const { data } = await (
        await createServerSupabase()
      )
        .from("tenants")
        .select("id")
        .in("id", tenantIds);
      return data?.map((t) => t.id);
    });
    expect(names).toEqual([strangerBrand]);
  });

  it("changes to the login and signing out reach Supabase Auth, and touch no cookie", async () => {
    const token = await newToken(stranger);
    browser.cookies.set("waggle_brand", "kept");
    await runAsMobile({ token }, async () => {
      const { data } = await (
        await createServerSupabase()
      ).auth.updateUser({ data: { full_name: "Sam Stranger" } });
      expect(data.user?.user_metadata.full_name).toBe("Sam Stranger");
    });
    expect(await redirectOf(runAsMobile({ token }, () => signOut()))).toBe("/login");
    expect(await redirectOf(runAsMobile({ token }, () => getCurrentUser()))).toBe("/login");
    expect(browser.cookieWrites).toEqual([]);
    stranger.token = await newToken(stranger);
  });

  it("deleting the login works, and leaves the browser's cookies alone", async () => {
    const leaving = await signUp();
    browser.cookies.set("waggle_brand", "kept");
    const form = new FormData();
    form.set("confirm", leaving.email);
    expect(
      await redirectOf(runAsMobile({ token: leaving.token }, () => deleteLogin({}, form))),
    ).toBe("/");
    const { data } = await db.auth.admin.getUserById(leaving.id);
    expect(data.user).toBeNull();
    expect(browser.cookieWrites).toEqual([]);
  });

  it("waits for the request (connection()) for the browser's login only", async () => {
    await runAsMobile({ token: owner.token }, () => createServerSupabase());
    expect(browser.connections).toBe(0);
    await createServerSupabase();
    expect(browser.connections).toBe(1);
  });

  it("two phones at once each get their own login, organizations and brand", async () => {
    const load = (token: string) =>
      runAsMobile({ token }, async () => {
        const [user, orgs, tenant] = await Promise.all([
          getCurrentUser(),
          listMyOrgs(),
          getCurrentTenant(),
        ]);
        return { user: user.id, orgs: orgs.length, tenant: tenant.id };
      });
    const [a, b] = await Promise.all([load(owner.token), load(stranger.token)]);
    expect(a).toEqual({ user: owner.id, orgs: 2, tenant: harbour });
    expect(b).toEqual({ user: stranger.id, orgs: 1, tenant: strangerBrand });
  });
});

describe("the open organization and brand come from the phone", () => {
  it("opens the brand in brandId, not the browser's", async () => {
    browser.cookies.set("waggle_brand", harbour);
    browser.cookies.set("waggle_org", group);
    const tenant = await runAsMobile({ token: owner.token, brandId: bloom }, () =>
      getCurrentTenant(),
    );
    expect(tenant).toMatchObject({ id: bloom, userId: owner.id, role: "owner" });
  });

  it("with no ids, ignores the browser's and opens the first", async () => {
    browser.cookies.set("waggle_brand", bloom);
    browser.cookies.set("waggle_org", group);
    await runAsMobile({ token: owner.token }, async () => {
      expect((await getCurrentTenant()).id).toBe(harbour);
      expect((await getOpenOrg())?.personal).toBe(true);
    });
  });

  it("opens orgId's brand, and getOpenOrg follows orgId, then the brand's", async () => {
    await runAsMobile({ token: owner.token, orgId: group }, async () => {
      expect((await getCurrentTenant()).id).toBe(roastery);
      expect((await getOpenOrg())?.id).toBe(group);
    });
    const open = await runAsMobile({ token: owner.token, brandId: roastery }, () => getOpenOrg());
    expect(open?.id).toBe(group);
  });

  it("a brand or organization the login isn't a member of opens nothing, never another", async () => {
    for (const ctx of [
      { token: owner.token, brandId: strangerBrand },
      { token: stranger.token, orgId: group },
      { token: stranger.token, orgId: group, brandId: strangerBrand },
    ]) {
      await runAsMobile(ctx, async () => {
        await expect(getCurrentTenant()).rejects.toThrow(BrandUnavailable);
        await expect(openBrandOrgId()).rejects.toThrow(BrandUnavailable);
        await expect(getOpenOrg()).rejects.toThrow(BrandUnavailable);
      });
    }
    // Theirs, but not in the organization named.
    const work = runAsMobile({ token: owner.token, orgId: group, brandId: bloom }, () =>
      getCurrentTenant(),
    );
    await expect(work).rejects.toThrow(BrandUnavailable);
  });

  it.each(["organization_members", "tenants", "tenant_members"])(
    "a failed read of %s is an error, not 'none'",
    async (table) => {
      const real = globalThis.fetch;
      vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
        new URL(input instanceof Request ? input.url : input).pathname.endsWith(`/${table}`)
          ? Promise.resolve(Response.json({ message: "down" }, { status: 500 }))
          : real(input, init),
      );
      try {
        for (const ctx of [{}, { orgId: group }, { brandId: bloom }]) {
          const work = runAsMobile({ token: owner.token, ...ctx }, () => getCurrentTenant());
          await expect(work).rejects.toThrow(/lookup failed/);
        }
      } finally {
        vi.stubGlobal("fetch", real);
      }
    },
  );

  it("a brand our team closed goes to /brands/closed, as on the website", async () => {
    const work = runAsMobile({ token: owner.token, brandId: closedBrand }, () =>
      getCurrentTenant(),
    );
    expect(await redirectOf(work)).toBe("/brands/closed");
    const org = runAsMobile({ token: owner.token, brandId: closedBrand }, () => openBrandOrgId());
    expect(await redirectOf(org)).toBe("/brands/closed");
  });

  it("an organization the work opens replaces the brand the app named", async () => {
    await runAsMobile({ token: owner.token, brandId: bloom }, async () => {
      await setOrgCookie(group);
      expect((await getCurrentTenant()).id).toBe(roastery);
    });
  });

  it("a brand the work opens is open for the rest of that work, with no cookie written", async () => {
    await runAsMobile({ token: owner.token, orgId: group }, async () => {
      expect(await openBrand(bloom)).toBe(true);
      expect((await getCurrentTenant()).id).toBe(bloom);
      expect((await getOpenOrg())?.personal).toBe(true);
    });
    expect(browser.cookieWrites).toEqual([]);
  });
});

describe("after()", () => {
  it("work left for after the response still runs as the phone's login and brand", async () => {
    // Next's own after(): callbacks wait until the response closes, outside runAsMobile.
    const closing: (() => void)[] = [];
    const waiting: Promise<unknown>[] = [];
    const afterContext = new AfterContext({
      waitUntil: (p) => void waiting.push(p),
      onClose: (done) => void closing.push(done),
      onTaskError: undefined,
    });
    let seen: unknown;
    await workAsyncStorage.run({ afterContext } as never, () =>
      workUnitAsyncStorage.run({ type: "request", phase: "action" } as never, () =>
        runAsMobile({ token: owner.token, brandId: bloom }, async () => {
          after(async () => {
            const tenant = await getCurrentTenant();
            seen = { user: tenant.userId, brand: tenant.id };
          });
        }),
      ),
    );
    expect(seen).toBeUndefined();
    for (const done of closing) done();
    // The first close adds the callbacks' own wait.
    await Promise.all(waiting);
    expect(seen).toEqual({ user: owner.id, brand: bloom });
  });
});

describe("outside a phone request nothing changes", () => {
  it("an Authorization header (or X-Waggle-*) is never read", async () => {
    browser.headers = new Headers({
      authorization: `Bearer ${owner.token}`,
      "x-waggle-org": group,
      "x-waggle-brand": bloom,
    });
    expect(await redirectOf(getCurrentUser())).toBe("/login");
    expect(await redirectOf(getCurrentTenant())).toBe("/login");
  });

  it("the cookie session and cookie brand decide, and opening a brand writes the cookies", async () => {
    const { error } = await (
      await createServerSupabase()
    ).auth.signInWithPassword({ email: owner.email, password: PASSWORD });
    expect(error).toBeNull();
    browser.headers = new Headers({ authorization: `Bearer ${stranger.token}` });
    browser.cookies.set("waggle_brand", bloom);
    expect((await getCurrentUser()).id).toBe(owner.id);
    expect((await getCurrentTenant()).id).toBe(bloom);

    // A choice that isn't theirs: the first brand, as before.
    browser.cookies.set("waggle_brand", strangerBrand);
    browser.cookies.set("waggle_org", strangerBrand);
    expect((await getCurrentTenant()).id).toBe(harbour);
    expect((await getOpenOrg())?.personal).toBe(true);

    // The phone's token wins over a browser session on the same request.
    const phone = await runAsMobile({ token: stranger.token }, () => getCurrentUser());
    expect(phone.id).toBe(stranger.id);

    expect(await openBrand(roastery)).toBe(true);
    expect(browser.cookies.get("waggle_brand")).toBe(roastery);
    expect(browser.cookies.get("waggle_org")).toBe(group);
    expect((await getCurrentTenant()).id).toBe(roastery);
    expect((await getOpenOrg())?.id).toBe(group);
  });
});
