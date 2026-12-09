import { describe, expect, it } from "vitest";
import { customerSummary, type SummaryInput, triesPhrase, triesResult, whenText } from "./summary";

// The real case (prod, 6 Dec): Google on an iPhone, free month started, then LinkedIn, Threads,
// Threads 11 s apart, nothing came back from any of them.
const tries = [
  { platform: "threads", outcome: null, startedAt: "2026-12-06T07:26:52Z", returnedAt: null },
  { platform: "threads", outcome: null, startedAt: "2026-12-06T07:26:41Z", returnedAt: null },
  { platform: "linkedin", outcome: null, startedAt: "2026-12-06T07:25:30Z", returnedAt: null },
];
const now = new Date("2026-12-06T09:00:00Z");
const input = (over: Partial<SummaryInput> = {}): SummaryInput => ({
  stage: "connect",
  attempts: tries,
  connected: [],
  reading: false,
  billing: { status: "trialing", trialEndsAt: "2027-01-01T07:20:00Z", planLabel: "Solo trial" },
  lastActivityAt: "2026-12-06T07:27:03Z",
  contact: { feedbackOk: true, smsOk: null },
  now,
  ...over,
});

describe("customerSummary", () => {
  it("the real case: stuck connecting, nothing finished, not failed", () => {
    expect(customerSummary(input())).toBe(
      "Stuck at: connecting · 3 tries (LinkedIn, Threads ×2) · nothing finished · last active 07:27 UTC · free month until 1 Jan · OK to contact ✓",
    );
  });
  it("the list's short version: stuck and tries only", () => {
    expect(customerSummary(input(), { short: true })).toBe(
      "Stuck at: connecting · 3 tries (LinkedIn, Threads ×2) · nothing finished",
    );
  });
  it("the list has outcomes only: no outcome or abandoned means nothing came back", () => {
    const lite = tries.map(({ returnedAt, ...t }) => (void returnedAt, t));
    expect(customerSummary(input({ attempts: lite }), { short: true })).toMatch(
      /nothing finished$/,
    );
  });
  it("a try under 15 minutes is in progress", () => {
    const soon = new Date("2026-12-06T07:30:00Z");
    expect(triesResult(tries, soon)).toBe("3 in progress");
    expect(triesResult(tries, new Date("2026-12-06T07:41:45Z"))).toBe(
      "1 in progress · 2 didn't finish",
    );
  });
  it("errors that came back are counted apart from nothing back", () => {
    const mixed = [
      { ...tries[0]!, outcome: "failed", returnedAt: "2026-12-06T07:27:10Z" },
      tries[1]!,
      { ...tries[2]!, outcome: "returned_without_account", returnedAt: "2026-12-06T07:26:00Z" },
    ];
    expect(triesResult(mixed, now)).toBe(
      "1 came back with an error · 1 came back without an account · 1 didn't finish",
    );
  });
  it("other stuck points", () => {
    const s = (over: Partial<SummaryInput>) =>
      customerSummary(input({ attempts: [], ...over }), { short: true });
    expect(s({ attempts: [] })).toBe("Stuck at: connecting · no tries yet");
    expect(s({ stage: "step2", reading: true, connected: ["instagram"] })).toBe(
      "Connected · reading",
    );
    expect(s({ stage: "step3", connected: ["instagram"] })).toBe(
      "Stuck at: setup · Instagram connected",
    );
    expect(s({ stage: "checkout", connected: ["instagram", "facebook"] })).toBe(
      "Stuck at: card · Instagram, Facebook connected",
    );
    expect(s({ stage: "active", connected: ["instagram"] })).toBe("Active · Instagram connected");
    expect(s({ stage: "no_business" })).toBe("Stuck at: connecting · never tapped a platform");
  });
  it("plan and contact parts, left out when unknown", () => {
    const full = (over: Partial<SummaryInput>) => customerSummary(input(over));
    expect(full({ billing: null, contact: undefined, lastActivityAt: null })).toBe(
      "Stuck at: connecting · 3 tries (LinkedIn, Threads ×2) · nothing finished",
    );
    expect(
      full({
        billing: { status: null, trialEndsAt: null, planLabel: "Free" },
        contact: { feedbackOk: false, smsOk: true },
      }),
    ).toMatch(/· no card yet · asked not to be contacted · texts OK ✓$/);
    expect(
      full({ billing: { status: "active", trialEndsAt: null, planLabel: "Solo paid monthly" } }),
    ).toMatch(/· Solo paid monthly ·/);
  });
});

describe("pieces", () => {
  it("tries phrase in first-tried order", () => {
    expect(triesPhrase(tries)).toBe("3 tries (LinkedIn, Threads ×2)");
    expect(triesPhrase([tries[0]!])).toBe("1 try (Threads)");
  });
  it("time today, else with the day", () => {
    expect(whenText("2026-12-06T07:27:03Z", now)).toBe("07:27 UTC");
    expect(whenText("2026-12-05T23:10:00Z", now)).toBe("5 Dec 23:10 UTC");
  });
});
