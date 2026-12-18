import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";
import { areas, registry } from "./registry";
import { answerMobile } from "./respond";

// What the phone app can reach. Only the list: each entry runs the website's own action, tested
// with real logins in tests/integration/mobile-*.test.ts.
const names = areas.flatMap((area) => Object.keys(area));
const entries = Object.entries(registry);

/** An `error` that is one of a few fixed words ("limit"), not a sentence (`string`). */
type CodeOf<Result> = Result extends { error?: infer E }
  ? string extends E
    ? never
    : Extract<E, string>
  : never;
/** The entries that answer with one: "accounts.sendFinishLink: limit". */
type Codes<Area> = Area extends unknown
  ? {
      [Name in keyof Area & string]: Area[Name] extends { run(input: never): Promise<infer R> }
        ? `${Name}: ${CodeOf<R>}`
        : `${Name}: can't be read`;
    }[keyof Area & string]
  : never;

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

  it("the contract the app's code is checked against has each of them, and no other", () => {
    const file = fileURLToPath(new URL("./contract.gen.d.ts", import.meta.url));
    const listed = readFileSync(file, "utf8").matchAll(/^ {2}"([^"]+)": \{/gm);
    expect([...listed].map(([, name]) => name)).toEqual(names.toSorted());
  });

  it.each(entries)("%s is an action with a real input", (name, entry) => {
    expect(name).toMatch(/^[a-z]+(-[a-z]+)*\.[a-z][A-Za-z]+$/);
    expect(entry.run).toBeTypeOf("function");
    expect(entry.input).toBeInstanceOf(z.ZodType);
    // Never "anything goes": nothing here takes a list.
    expect(entry.input.safeParse([]).success).toBe(false);
  });

  it("has Today's and the Inbox's actions, and not their settings", () => {
    const today = [
      "today.loadToday",
      "today.loadFreeToday",
      "weekly.checkNowAction",
      "weekly.weeklyProgressAction",
      "idle.dismissIdleNotice",
    ];
    const inbox = [
      "approvals.loadInboxList",
      "approvals.loadInboxItem",
      "catch-up.loadMissed",
      "approvals.attachmentPreviewUrl",
      "approvals.voicemailUrlAction",
      "approvals.sendingProgressAction",
      "approvals.undoApprovalAction",
      "approvals.sendAllReadyAction",
      "approvals.markHandledAction",
      "approvals.retryItemAction",
      "approvals.hideSpamAction",
      "approvals.unhideAction",
      "approvals.notSpamAction",
      "approvals.replyPubliclyAction",
      "approvals.ignorePersonAction",
      "approvals.unignorePersonAction",
      "approvals.markConversationSeen",
    ];
    expect([...today, ...inbox].filter((name) => !names.includes(name))).toEqual([]);
    const settings =
      /autonomy|setRepliesPaused|AutoHide|writeRepliesAfterUpgrade|sendTemplate|moveSender|calendar|searchInbox/i;
    expect(names.filter((name) => settings.test(name))).toEqual([]);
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

  it("an action's error is words for the owner, never a code (checked by pnpm typecheck)", () => {
    // The endpoint sends `error` as the message, and the app shows it as it is.
    expectTypeOf<Codes<(typeof areas)[number]>>().toBeNever();
  });

  it("nothing that pays, makes a session, leaves for the website or takes another service's key", () => {
    const never =
      /checkout|freeMonth|billing|\.signIn$|signOut|handoff|signInLink|inApp|blocked|bluesky|ownKey|connectAccount|connectFacebookPage/i;
    expect(names.filter((name) => never.test(name))).toEqual([]);
  });
});
