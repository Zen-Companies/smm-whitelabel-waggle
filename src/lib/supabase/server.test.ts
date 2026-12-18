import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mobileContext, runAsMobile } from "@/lib/mobile/context";

// getCurrentUser with a stand-in for Supabase Auth. Real logins: mobile-session.test.ts.
const stubs = vi.hoisted(() => {
  const getUser = vi.fn();
  return { getUser, client: () => ({ auth: { getUser } }) };
});
vi.mock("@supabase/supabase-js", () => ({ createClient: stubs.client }));
vi.mock("@supabase/ssr", () => ({ createServerClient: stubs.client }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }));

import { getCurrentUser } from "./server";

const user = { id: "user-1" };
const answers = (status: number | undefined) =>
  stubs.getUser.mockResolvedValue({ data: { user: null }, error: { status } });
const toLogin = { digest: expect.stringMatching(/^NEXT_REDIRECT;.*;\/login;/) };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  stubs.getUser.mockResolvedValue({ data: { user }, error: null });
});
afterEach(() => vi.unstubAllEnvs());

describe("on the phone", () => {
  it.each([undefined, 0, 429, 500, 503])("Supabase Auth failing (%s) is an error", async (s) => {
    answers(s);
    await expect(runAsMobile({ token: "t" }, getCurrentUser)).rejects.toEqual({ status: s });
  });

  it.each([400, 401, 403, 404])("a refusal (%s) goes to sign in", async (status) => {
    answers(status);
    await expect(runAsMobile({ token: "t" }, getCurrentUser)).rejects.toMatchObject(toLogin);
  });

  it("asks once per request, and never shares the answer with another", async () => {
    const twice = async () => [await getCurrentUser(), await getCurrentUser()];
    expect(await runAsMobile({ token: "a" }, twice)).toEqual([user, user]);
    expect(stubs.getUser).toHaveBeenCalledTimes(1);
    const other = { id: "user-2" };
    stubs.getUser.mockResolvedValue({ data: { user: other }, error: null });
    expect(await runAsMobile({ token: "b" }, twice)).toEqual([other, other]);
    expect(mobileContext()).toBeNull();
  });

  it("a failed check is asked again", async () => {
    await runAsMobile({ token: "a" }, async () => {
      answers(503);
      await expect(getCurrentUser()).rejects.toEqual({ status: 503 });
      stubs.getUser.mockResolvedValue({ data: { user }, error: null });
      expect(await getCurrentUser()).toEqual(user);
    });
  });
});

describe("in a browser", () => {
  it.each([undefined, 403, 429, 503])("no user (%s) goes to sign in, as always", async (status) => {
    answers(status);
    await expect(getCurrentUser()).rejects.toMatchObject(toLogin);
  });

  it("asks every time", async () => {
    await getCurrentUser();
    await getCurrentUser();
    expect(stubs.getUser).toHaveBeenCalledTimes(2);
  });
});
