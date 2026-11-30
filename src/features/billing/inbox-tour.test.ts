import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  offerHref,
  preCardRoute,
  seesPreCard,
  TOUR_START,
  TOUR_STEPS,
  tourAgainHref,
  tourReducer,
  tourSeen,
  withTourSeen,
  type TourAction,
  type TourState,
} from "./inbox-tour";
import { EXAMPLE_ANSWER, EXAMPLE_CONVERSATIONS, EXAMPLE_THANKS } from "./inbox-tour-examples";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("who gets the tour and the offer (approved 1 Dec)", () => {
  const start = { open: false as const, reason: "start" };
  it("the Owner of a card-first organization without a free month", () => {
    expect(seesPreCard({ access: start, isOwner: true })).toBe(true);
  });
  it("not invited teammates (they keep the owner-only card)", () => {
    expect(seesPreCard({ access: start, isOwner: false })).toBe(false);
  });
  it("not Free mode, a free month or a plan (access open)", () => {
    expect(seesPreCard({ access: { open: true }, isOwner: true })).toBe(false);
  });
  it("not after a free month or plan ended (they keep the restart screen)", () => {
    expect(seesPreCard({ access: { open: false, reason: "trial_ended" }, isOwner: true })).toBe(
      false,
    );
    expect(seesPreCard({ access: { open: false, reason: "plan_ended" }, isOwner: true })).toBe(
      false,
    );
  });
});

describe("the tour shows once per login (cookie waggle-tour-seen)", () => {
  it("not seen yet", () => {
    expect(tourSeen(undefined, A)).toBe(false);
    expect(tourSeen("", A)).toBe(false);
  });
  it("once seen, only for that login", () => {
    const c = withTourSeen(undefined, A);
    expect(tourSeen(c, A)).toBe(true);
    expect(tourSeen(c, B)).toBe(false);
  });
  it("two logins on one browser each see it once", () => {
    const c = withTourSeen(withTourSeen(undefined, A), B);
    expect(tourSeen(c, A) && tourSeen(c, B)).toBe(true);
  });
  it("keeps the newest five, ignores junk, never twice", () => {
    const ids = Array.from(
      { length: 7 },
      (_, i) => `${String(i).repeat(8)}-1111-4111-8111-111111111111`,
    );
    const c = ids.reduce<string>((acc, id) => withTourSeen(acc, id), "nonsense.<script>");
    expect(c.split(".")).toHaveLength(5);
    expect(tourSeen(c, ids[0])).toBe(false);
    expect(tourSeen(c, ids[6])).toBe(true);
    expect(c).not.toContain("script");
    expect(withTourSeen(withTourSeen(undefined, A), A)).toBe(A);
  });
});

describe("where each page goes before the card", () => {
  it("sign-up lands on /welcome: first time the tour, after it the offer", () => {
    expect(preCardRoute("/welcome", false)).toEqual({ kind: "redirect", to: "/inbox" });
    expect(preCardRoute("/welcome", true)).toEqual({ kind: "redirect", to: "/plan" });
  });
  it("a Team pick at sign-up rides along", () => {
    expect(preCardRoute("/welcome?start=team", false)).toEqual({
      kind: "redirect",
      to: "/inbox?pick=team",
    });
    expect(preCardRoute("/welcome?pick=team", true)).toEqual({
      kind: "redirect",
      to: "/plan?pick=team",
    });
    expect(preCardRoute("/welcome?start=solo", false)).toEqual({
      kind: "redirect",
      to: "/inbox",
    });
  });
  it("/inbox is the tour the first time; after it, /plan", () => {
    expect(preCardRoute("/inbox", false)).toEqual({ kind: "tour" });
    expect(preCardRoute("/inbox?pick=team", false)).toEqual({ kind: "tour" });
    expect(preCardRoute("/inbox?pick=team", true)).toEqual({
      kind: "redirect",
      to: "/plan?pick=team",
    });
  });
  it("See the tour again: /inbox?tour=1 shows it even when seen", () => {
    expect(preCardRoute("/inbox?tour=1", true)).toEqual({ kind: "tour" });
  });
  it("/plan is always the offer", () => {
    expect(preCardRoute("/plan", false)).toEqual({ kind: "offer" });
    expect(preCardRoute("/plan?start=team", true)).toEqual({ kind: "offer" });
  });
  it("every other dashboard and setup page: tour first, then the offer", () => {
    for (const p of ["/today", "/posts", "/teach", "/settings/accounts", "/setup?step=2", "/"]) {
      expect(preCardRoute(p, false)).toEqual({ kind: "redirect", to: "/inbox" });
      expect(preCardRoute(p, true)).toEqual({ kind: "redirect", to: "/plan" });
    }
    expect(preCardRoute("/inbox/answered", true)).toEqual({ kind: "redirect", to: "/plan" });
  });
  it("the tour ends on /plan with the pick kept", () => {
    expect(offerHref("solo")).toBe("/plan");
    expect(offerHref("team")).toBe("/plan?pick=team");
    expect(tourAgainHref("solo")).toBe("/inbox?tour=1");
    expect(tourAgainHref("team")).toBe("/inbox?tour=1&pick=team");
    expect(preCardRoute(tourAgainHref("team"), true)).toEqual({ kind: "tour" });
  });
});

describe("the tour's 3 steps (clicks only)", () => {
  const run = (...actions: TourAction[]) =>
    actions.reduce<TourState>((s, a) => tourReducer(s, a), TOUR_START);

  it("starts on step 1 with Sam open", () => {
    expect(TOUR_START).toMatchObject({ step: 1, open: "sam", done: false });
  });
  it("1 → Next → 2 on Sam's conversation", () => {
    expect(run({ type: "next" })).toMatchObject({ step: 2, open: "sam" });
  });
  it("2: Send shows Sent, then Sam answers and step 3 opens Alex", () => {
    const sent = run({ type: "next" }, { type: "send" });
    expect(sent).toMatchObject({ step: 2, sent: true, thanked: false });
    expect(tourReducer(sent, { type: "thanked" })).toMatchObject({
      step: 3,
      open: "alex",
      thanked: true,
    });
  });
  it("Next on step 2 does nothing: the owner taps Send", () => {
    const s = run({ type: "next" });
    expect(tourReducer(s, { type: "next" })).toBe(s);
  });
  it("3: Add to answers saves, then Next ends the tour", () => {
    const s = run({ type: "next" }, { type: "send" }, { type: "thanked" });
    expect(tourReducer(s, { type: "next" })).toBe(s);
    const saved = tourReducer(s, { type: "add" });
    expect(saved.saved).toBe(true);
    expect(tourReducer(saved, { type: "next" }).done).toBe(true);
  });
  it("steps can't be skipped by the wrong tap", () => {
    expect(run({ type: "send" })).toEqual(TOUR_START);
    expect(run({ type: "add" })).toEqual(TOUR_START);
    expect(run({ type: "thanked" })).toEqual(TOUR_START);
  });
  it("Skip tour ends it from any step, and nothing moves after", () => {
    expect(run({ type: "skip" }).done).toBe(true);
    expect(run({ type: "next" }, { type: "skip" }).done).toBe(true);
    const done = run({ type: "skip" });
    expect(tourReducer(done, { type: "next" })).toBe(done);
  });
  it("opening another example keeps the step", () => {
    expect(run({ type: "open", id: "jordan" })).toMatchObject({ step: 1, open: "jordan" });
  });
  it("the steps' words as approved", () => {
    expect(TOUR_STEPS[1].title).toBe(
      "Messages from Instagram, Facebook, TikTok and Google land here.",
    );
    expect(TOUR_STEPS[2].title).toBe("Waggle already wrote the reply. Tap Send.");
    expect(TOUR_STEPS[3].title).toBe("Tap Add to answers. Waggle uses it every time.");
  });
});

describe("the example conversations", () => {
  it("four generic ones, as approved", () => {
    expect(EXAMPLE_CONVERSATIONS.map((c) => [c.name, c.platformName, c.text])).toEqual([
      ["Sam", "Instagram", "Hi! Are you open today?"],
      ["Alex", "Facebook", "How much does it cost?"],
      ["Jordan", "Google", "5 stars: great service!"],
      ["Riley", "Facebook", "Is this still available?"],
    ]);
    expect(EXAMPLE_CONVERSATIONS[0].reply).toBe(
      "Hi! Yes, we're open until 6 today. See you soon 😊",
    );
    expect(EXAMPLE_CONVERSATIONS[1].reply).toBeNull();
    expect(EXAMPLE_THANKS).toBe("Perfect, thank you!");
    expect(EXAMPLE_ANSWER).toBe("Prices start at $25. Message us for a quote.");
  });
});

// The example data lives in the browser only: never saved, sent, or mixed with real data.
describe("example data never reaches server code", () => {
  const SRC = join(__dirname, "..", "..");
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
    });
  const all = files(SRC);
  const importers = all.filter(
    (f) =>
      !/\.test\.tsx?$/.test(f) &&
      !f.endsWith("inbox-tour-examples.ts") &&
      /from "\.\/inbox-tour-examples"|billing\/inbox-tour-examples"/.test(readFileSync(f, "utf8")),
  );

  it("only the tour's client view imports the examples (inbox-tour.ts only for its type)", () => {
    const names = importers.map((f) => relative(SRC, f).replaceAll("\\", "/")).sort();
    expect(names).toEqual([
      "features/billing/inbox-tour-view.tsx",
      "features/billing/inbox-tour.ts",
    ]);
    expect(readFileSync(join(SRC, "features/billing/inbox-tour.ts"), "utf8")).toMatch(
      /import type \{ ExampleId \} from "\.\/inbox-tour-examples"/,
    );
  });

  it("the tour's view is client-only and calls no server action, database or AI", () => {
    const view = readFileSync(join(SRC, "features/billing/inbox-tour-view.tsx"), "utf8");
    expect(view.startsWith('"use client"')).toBe(true);
    expect(view).not.toMatch(/actions"|supabase|@\/lib\/llm|@\/lib\/social|fetch\(/);
    // Its local imports: none is a server action file.
    for (const m of view.matchAll(/from "\.\/([\w-]+)"/g)) {
      const p = join(SRC, "features/billing", m[1]);
      const src = [".ts", ".tsx"].map((x) => p + x).find((x) => all.includes(x));
      expect(src && readFileSync(src, "utf8").includes('"use server"')).toBeFalsy();
    }
  });
});
