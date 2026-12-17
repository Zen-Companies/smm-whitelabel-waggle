import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { areas, registry } from "./registry";
import { answerMobile } from "./respond";

// What the phone app can reach. Only the list: each entry runs the website's own action, tested
// with real logins in tests/integration/mobile-*.test.ts.
const names = areas.flatMap((area) => Object.keys(area));
const entries = Object.entries(registry);

const ask = async (name: string) => {
  const url = `https://app.gowaggle.ai/api/mobile/v1/${name}`;
  const response = await answerMobile(name, new Request(url, { method: "POST", body: "[]" }));
  return [response.status, (await response.json()).error.code];
};

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:1");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "never-used");
});
afterEach(() => vi.unstubAllEnvs());

describe("the phone app's actions", () => {
  it("each name is there once: no area hides another's", () => {
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
    expect(names.toSorted()).toEqual(Object.keys(registry).toSorted());
  });

  it.each(entries)("%s is an action with a real input", (name, entry) => {
    expect(name).toMatch(/^[a-z]+(-[a-z]+)*\.[a-z][A-Za-z]+$/);
    expect(entry.run).toBeTypeOf("function");
    expect(entry.input).toBeInstanceOf(z.ZodType);
    // Never "anything goes": nothing here takes a list.
    expect(entry.input.safeParse([]).success).toBe(false);
  });

  it("only sign-up and the password reset work without a login", async () => {
    const open = entries.filter(([, e]) => e.auth === "public").map(([name]) => name);
    expect(open.toSorted()).toEqual(["tenants.requestPasswordReset", "tenants.signUp"]);
    for (const name of names) {
      const answer = open.includes(name) ? [400, "bad_input"] : [401, "unauthenticated"];
      expect([name, ...(await ask(name))]).toEqual([name, ...answer]);
    }
  });

  it("only these answer whatever brand the app has open", () => {
    const any = entries.filter(([, e]) => e.brand === "any").map(([name]) => name);
    expect(any.toSorted()).toEqual([
      "auth.afterSignIn",
      "feedback.sendFeedback",
      "orgs.loadPendingInvites",
      "orgs.respondToInvite",
      "setup.current",
    ]);
  });

  it("nothing that pays, makes a session, leaves for the website or takes another service's key", () => {
    const never =
      /checkout|freeMonth|billing|\.signIn$|signOut|handoff|signInLink|inApp|blocked|bluesky|ownKey|connectAccount|connectFacebookPage/i;
    expect(names.filter((name) => never.test(name))).toEqual([]);
  });
});
