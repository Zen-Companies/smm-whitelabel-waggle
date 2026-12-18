import { notFound, permanentRedirect, redirect } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { mobileContext } from "@/lib/mobile/context";
import { action } from "./action";

// The endpoint's rules, with made-up actions and a stand-in for Supabase Auth. The real route with
// real logins: tests/integration/mobile-endpoint.test.ts.
const stubs = vi.hoisted(() => ({
  entries: {} as Record<string, unknown>,
  getUser: vi.fn(),
  openIds: vi.fn(),
  capture: vi.fn(),
}));
vi.mock("./registry", () => ({ registry: stubs.entries }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({ auth: { getUser: stubs.getUser } }),
}));
vi.mock("@/features/tenants", () => ({ openBrandIds: stubs.openIds }));
vi.mock("@sentry/nextjs", () => ({ captureException: stubs.capture }));

import { answerMobile } from "./respond";

const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
const TOKEN = jwt({ sub: "user-1" });

const run = vi.fn();
const ask = (
  name: string,
  { token = TOKEN as string | null, body = "{}", headers = {} as Record<string, string> } = {},
) =>
  answerMobile(
    name,
    new Request(`https://app.gowaggle.ai/api/mobile/v1/${name}`, {
      method: "POST",
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
      body,
    }),
  );
const answer = async (response: Promise<Response>) => {
  const res = await response;
  return { status: res.status, body: await res.json() };
};
const code = async (response: Promise<Response>) => {
  const { status, body } = await answer(response);
  expect(body).toEqual({
    ok: false,
    error: { code: expect.any(String), message: expect.any(String) },
  });
  return [status, body.error.code];
};

beforeEach(() => {
  vi.stubEnv("APP_URL", "https://app.gowaggle.ai");
  vi.resetAllMocks();
  stubs.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  Object.assign(stubs.entries, {
    "test.run": action({ input: z.object({ n: z.number().optional() }), run }),
    "test.any": action({ input: z.object({}), run, brand: "any" }),
    "test.public": action({ input: z.object({}), run, auth: "public" }),
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("which actions exist", () => {
  it.each(["test.nope", "__proto__", "constructor", "toString", "hasOwnProperty", ""])(
    "%j → 404, before the login is looked at",
    async (name) => {
      expect(await code(ask(name, { token: null }))).toEqual([404, "unknown_action"]);
      expect(stubs.getUser).not.toHaveBeenCalled();
    },
  );
});

describe("who may call", () => {
  it("no token → 401, without asking Supabase", async () => {
    expect(await code(ask("test.run", { token: null }))).toEqual([401, "unauthenticated"]);
    expect(
      await code(ask("test.run", { token: null, headers: { authorization: "Basic abc" } })),
    ).toEqual([401, "unauthenticated"]);
    expect(stubs.getUser).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it("a token Supabase refuses → 401, also when the input is wrong", async () => {
    stubs.getUser.mockResolvedValue({ data: { user: null }, error: { status: 403 } });
    expect(await code(ask("test.run", { body: "nope" }))).toEqual([401, "unauthenticated"]);
    expect(run).not.toHaveBeenCalled();
  });

  it("Supabase not answering is our problem, not a signed-out app → 500", async () => {
    for (const status of [undefined, 0, 429, 503]) {
      stubs.getUser.mockResolvedValue({ data: { user: null }, error: { status } });
      expect(await code(ask("test.run"))).toEqual([500, "server_error"]);
    }
    expect(run).not.toHaveBeenCalled();
  });

  it("an AI assistant's token (client_id) → 403, whatever the action or input", async () => {
    for (const client_id of ["assistant", "", null]) {
      const token = jwt({ sub: "user-1", client_id });
      expect(await code(ask("test.run", { token, body: "nope" }))).toEqual([
        403,
        "client_not_allowed",
      ]);
      expect(await code(ask("test.any", { token }))).toEqual([403, "client_not_allowed"]);
    }
    expect(run).not.toHaveBeenCalled();
  });

  it("a token whose claims can't be read → 401", async () => {
    expect(await code(ask("test.run", { token: "h.!!.s" }))).toEqual([401, "unauthenticated"]);
    expect(await code(ask("test.run", { token: "opaque" }))).toEqual([401, "unauthenticated"]);
  });

  it("a public action runs with no login, and ignores what was sent", async () => {
    let seen: unknown;
    run.mockImplementation(async () => void (seen = mobileContext()));
    const headers = { "x-waggle-org": "org-1", "x-waggle-brand": "brand-1" };
    expect((await answer(ask("test.public", { headers }))).status).toBe(200);
    expect(seen).toEqual({ token: "" });
    expect(stubs.getUser).not.toHaveBeenCalled();
    expect(stubs.openIds).not.toHaveBeenCalled();
  });
});

describe("the input", () => {
  it.each(['{"n":"two"}', "not json", "[]", "null"])("%s → 400, not run", async (body) => {
    expect(await code(ask("test.run", { body }))).toEqual([400, "bad_input"]);
    expect(run).not.toHaveBeenCalled();
  });

  it("reaches the action as the app's login, organization and brand; no body is {}", async () => {
    let seen: unknown;
    run.mockImplementation(async (input) => void (seen = [input, mobileContext()]));
    stubs.openIds.mockResolvedValue({ orgId: "org-1", brandId: "brand-1" });
    const headers = { "x-waggle-org": "org-1", "x-waggle-brand": "brand-1" };
    await ask("test.run", { body: '{"n":2,"extra":1}', headers });
    expect(seen).toEqual([{ n: 2 }, { token: TOKEN, orgId: "org-1", brandId: "brand-1" }]);
    await ask("test.run", { body: "" });
    expect(seen).toEqual([{}, { token: TOKEN }]);
  });
});

describe("the organization and brand the app has open", () => {
  const brand = { "x-waggle-brand": "brand-1" };
  const org = { "x-waggle-org": "org-1" };

  it.each([
    [brand, { orgId: "org-1", brandId: "brand-2" }],
    [brand, { orgId: "org-1", brandId: null }],
    [org, { orgId: "org-2", brandId: "brand-1" }],
    [
      { ...org, ...brand },
      { orgId: "org-1", brandId: "brand-2" },
    ],
  ])("%j when %j would open → 403, not run", async (headers, open) => {
    stubs.openIds.mockResolvedValue(open);
    expect(await code(ask("test.run", { headers }))).toEqual([403, "brand_unavailable"]);
    expect(run).not.toHaveBeenCalled();
  });

  it("an organization with no brand yet is still the one the app has open", async () => {
    stubs.openIds.mockResolvedValue({ orgId: "org-1", brandId: null });
    expect((await answer(ask("test.run", { headers: org }))).status).toBe(200);
  });

  it("is not looked up when the app names none, or the action takes any", async () => {
    expect((await answer(ask("test.run"))).status).toBe(200);
    expect((await answer(ask("test.any", { headers: brand }))).status).toBe(200);
    expect(stubs.openIds).not.toHaveBeenCalled();
  });

  it("a lookup that redirects: to sign in → 401, anywhere else → 403, never run", async () => {
    stubs.openIds.mockImplementation(async () => redirect("/login"));
    expect(await code(ask("test.run", { headers: brand }))).toEqual([401, "unauthenticated"]);
    stubs.openIds.mockImplementation(async () => redirect("/beta"));
    expect(await code(ask("test.run", { headers: brand }))).toEqual([403, "brand_unavailable"]);
    expect(run).not.toHaveBeenCalled();
  });
});

describe("the action's answer", () => {
  it("its result is data", async () => {
    run.mockResolvedValue({ rejected: true });
    expect(await answer(ask("test.run"))).toEqual({
      status: 200,
      body: { ok: true, data: { rejected: true } },
    });
    run.mockResolvedValue(0);
    expect((await answer(ask("test.run"))).body).toEqual({ ok: true, data: 0 });
    run.mockResolvedValue(undefined);
    expect((await answer(ask("test.run"))).body).toEqual({ ok: true, data: null });
  });

  it("its own { error } → 422 with its words", async () => {
    run.mockResolvedValue({ error: "Add their name.", field: "name" });
    expect(await answer(ask("test.run"))).toEqual({
      status: 422,
      body: { ok: false, error: { code: "action_error", message: "Add their name." } },
    });
  });

  it.each([
    { ok: false, reason: "upgrade" },
    { error: "" },
    { error: null },
    { error: { x: 1 } },
    "error",
  ])("%j is data, not an error", async (result) => {
    run.mockResolvedValue(result);
    expect(await answer(ask("test.run"))).toEqual({
      status: 200,
      body: { ok: true, data: result },
    });
  });

  it("a redirect is where to go next", async () => {
    run.mockImplementation(async () => redirect("/setup/answer?from=dms"));
    const expected = {
      status: 200,
      body: {
        ok: true,
        data: null,
        next: { route: "onboarding/answer", params: { from: "dms" } },
      },
    };
    expect(await answer(ask("test.run"))).toEqual(expected);
    run.mockImplementation(async () => permanentRedirect("/setup/answer?from=dms"));
    expect(await answer(ask("test.run"))).toEqual(expected);
  });

  it("a redirect keeps an address with a semicolon whole", async () => {
    run.mockImplementation(async () => redirect("/inbox?q=a;b"));
    expect((await answer(ask("test.run"))).body.next).toEqual({
      route: "tabs/inbox",
      params: { q: "a;b" },
    });
  });

  it("a redirect to sign in → 401", async () => {
    run.mockImplementation(async () => redirect("/login?next=/inbox"));
    expect(await code(ask("test.run"))).toEqual([401, "unauthenticated"]);
  });

  it("notFound() → 404", async () => {
    run.mockImplementation(async () => notFound());
    expect(await code(ask("test.run"))).toEqual([404, "not_found"]);
    expect(stubs.capture).not.toHaveBeenCalled();
  });

  it("a crash → 500 with nothing internal, reported with the action's name only", async () => {
    const error = new Error("relation secret_table does not exist");
    run.mockRejectedValue(error);
    const { status, body } = await answer(ask("test.run", { body: '{"n":7}' }));
    expect(status).toBe(500);
    expect(body).toEqual({
      ok: false,
      error: { code: "server_error", message: "Something went wrong. Try again." },
    });
    expect(stubs.capture.mock.calls).toEqual([[error, { extra: { action: "test.run" } }]]);
  });

  it("a result that can't be sent is a crash too", async () => {
    run.mockResolvedValue({ big: BigInt(1) });
    expect(await code(ask("test.run"))).toEqual([500, "server_error"]);
  });
});
