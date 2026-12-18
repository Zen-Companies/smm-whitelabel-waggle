import { describe, expect, it } from "vitest";
import {
  answeredSplit,
  checkedLine,
  checkingLabel,
  couldntReadLine,
  firstRunLine,
  foundLine,
  quietLine,
  readingLine,
  usedTodayLine,
  vsLastWeek,
  waitingLine,
  weekRange,
} from "./copy";
import type { WeekCardData } from "./data";
import type { WeekSummary } from "./summary";
import { weekView } from "./week-view";

// Your week as the website's card showed it before its reading moved here (board "Your week").

const zone = "Asia/Manila";

const empty: WeekCardData = {
  latest: null,
  active: null,
  checkNow: { open: true, lastAt: null },
  nextRun: "2026-12-21T23:00:00Z",
};

const summary = (over: Partial<WeekSummary> = {}): WeekSummary => ({
  cameIn: 12,
  answeredByWaggle: 7,
  answeredByYou: 2,
  waiting: 3,
  closingToday: 1,
  found: 2,
  tooOld: 1,
  previousCameIn: 8,
  accounts: [
    { id: "a1", platform: "instagram", name: "harbour", state: "read", reason: null, count: 8 },
    { id: "a2", platform: "facebook", name: "harbour", state: "failed", reason: null, count: 4 },
  ],
  topics: [{ topic: "hours", label: "Opening hours", count: 5 }],
  gaps: [],
  ...over,
});

const run = (s: WeekSummary): WeekCardData => ({
  ...empty,
  latest: {
    trigger: "monday",
    from: "2026-12-08T16:00:00Z",
    to: "2026-12-15T16:00:00Z",
    finishedAt: "2026-12-15T23:05:00Z",
    summary: s,
  },
});

describe("weekView", () => {
  it("before the first check-up: when it runs, and Check now ready", () => {
    const view = weekView(empty, zone, []);
    expect(view).toEqual({
      initial: { kind: "idle" },
      subtitle: {
        range: null,
        shortRange: null,
        checked: null,
        firstRun: firstRunLine(new Date(empty.nextRun), zone),
      },
      couldntRead: null,
      quiet: null,
      tiles: [],
      accounts: [],
      topics: [],
      gaps: [],
      gapsTitle: null,
    });
  });

  it("a check-up running: Check now shows its progress", () => {
    const active = { runId: "r1", done: 1, total: 3, reading: ["Instagram"] };
    expect(weekView({ ...empty, active }, zone, []).initial).toEqual({
      kind: "checking",
      runId: "r1",
      label: checkingLabel(1, 3),
      note: readingLine(["Instagram"]),
    });
    expect(weekView({ ...empty, active: { ...active, total: 0 } }, zone, []).initial).toMatchObject(
      { label: "Checking…" },
    );
  });

  it("Check now already used today", () => {
    const lastAt = "2026-12-18T02:00:00Z";
    const view = weekView({ ...empty, checkNow: { open: false, lastAt } }, zone, []);
    expect(view.initial).toEqual({ kind: "used", line: usedTodayLine(new Date(lastAt), zone) });
  });

  it("a week with messages: the four numbers, accounts, what people wanted, the gaps", () => {
    const s = summary();
    const gaps = [{ text: "Parking?", times: 2 }];
    const view = weekView(run(s), zone, gaps);
    const latest = run(s).latest!;
    expect(view.subtitle).toEqual({
      range: weekRange(new Date(latest.from), new Date(latest.to), zone),
      shortRange: weekRange(new Date(latest.from), new Date(latest.to), zone, "short"),
      checked: checkedLine(new Date(latest.finishedAt), 2, zone),
      firstRun: null,
    });
    expect(view.couldntRead).toBe(couldntReadLine(["Facebook"]));
    expect(view.quiet).toBeNull();
    expect(view.tiles).toEqual([
      { n: 12, label: "came in", sub: vsLastWeek(12, 8) },
      { n: 9, label: "answered", sub: answeredSplit(7, 2) },
      { n: 3, label: "still waiting", sub: waitingLine(1) },
      { n: 2, label: "found that Waggle missed", short: "Waggle missed", sub: foundLine(2, 1) },
    ]);
    expect(view.accounts).toEqual([
      { id: "a1", platform: "instagram", label: "Instagram", count: 8, share: 100 },
      { id: "a2", platform: "facebook", label: "Facebook", count: 4, share: 50 },
    ]);
    expect(view.topics).toEqual(s.topics);
    expect(view.gaps).toEqual(gaps);
    expect(view.gapsTitle).toBe("1 question your answers don't cover");
  });

  it("a quiet week: one line, no numbers", () => {
    const view = weekView(run(summary({ cameIn: 0, accounts: [] })), zone, []);
    expect(view.quiet).toBe(quietLine(0));
    expect(view.tiles).toEqual([]);
    expect(view.accounts).toEqual([]);
    expect(view.topics).toEqual([]);
  });
});
