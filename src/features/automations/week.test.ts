import { describe, expect, it } from "vitest";
import type { CommentAutomationLogEntry } from "@/lib/social/types";
import {
  automationWeek,
  lastAgo,
  automationsWeekCounts,
  automationsWeekLine,
  automationsWeekRows,
  AUTOMATIONS_WEEK_TITLE,
  reachesPastWeek,
  weekLine,
} from "./week";

const now = new Date("2026-12-09T12:00:00Z");
const log = (
  status: CommentAutomationLogEntry["status"],
  at: string | null,
): CommentAutomationLogEntry => ({ id: at ?? "x", who: "@a", status, at, source: null });

describe("automationWeek", () => {
  it("counts this week's sent and failed DMs, and the latest sent", () => {
    const week = automationWeek(
      [
        log("sent", "2026-12-09T10:00:00Z"),
        log("sent", "2026-12-08T10:00:00Z"),
        log("failed", "2026-12-07T10:00:00Z"),
        log("skipped", "2026-12-07T10:00:00Z"),
        log("sent", "2026-12-01T10:00:00Z"),
        log("sent", null),
      ],
      now,
    );
    expect(week).toEqual({ sent: 2, failed: 1, lastAt: "2026-12-09T10:00:00Z" });
  });

  it("knows when a page reaches back past the week", () => {
    expect(reachesPastWeek([log("sent", "2026-12-09T10:00:00Z")], now)).toBe(false);
    expect(reachesPastWeek([log("sent", "2026-12-01T10:00:00Z")], now)).toBe(true);
  });
});

describe("weekLine (Teach Waggle › Automations)", () => {
  it("the board's three rows", () => {
    expect(
      weekLine(
        { trigger: "comment", platformPostId: "178" },
        { sent: 18, failed: 0, lastAt: "2026-12-09T10:00:00Z" },
        now,
      ),
    ).toBe("This post · this week: 18 sent · last 2 h ago");
    expect(
      weekLine(
        { trigger: "comment", platformPostId: null },
        { sent: 5, failed: 1, lastAt: "2026-12-09T10:00:00Z" },
        now,
      ),
    ).toBe("All posts · this week: 5 sent · 1 couldn't send");
    expect(
      weekLine(
        { trigger: "story_mention", platformPostId: null },
        { sent: 5, failed: 0, lastAt: "2026-12-08T09:00:00Z" },
        now,
      ),
    ).toBe("This week: 5 sent · last yesterday");
    expect(
      weekLine(
        { trigger: "comment", platformPostId: null },
        { sent: 0, failed: 0, lastAt: null },
        now,
      ),
    ).toBe("All posts · this week: 0 sent");
  });

  it("lastAgo", () => {
    expect(lastAgo("2026-12-09T11:59:40Z", now)).toBe("just now");
    expect(lastAgo("2026-12-09T11:30:00Z", now)).toBe("30 min ago");
    expect(lastAgo("2026-12-06T11:00:00Z", now)).toBe("3 days ago");
  });
});

describe("Automations this week (Today, the no-card home, My automations)", () => {
  it("adds up per kind and lists only what ran", () => {
    const counts = automationsWeekCounts(
      [
        { automation: { trigger: "comment" }, week: { sent: 18, failed: 0, lastAt: null } },
        { automation: { trigger: "comment" }, week: { sent: 5, failed: 1, lastAt: null } },
        { automation: { trigger: "story_mention" }, week: { sent: 5, failed: 0, lastAt: null } },
      ],
      2,
    );
    expect(counts).toEqual({ details: 23, storyThanks: 5, quietLeads: 2 });
    expect(automationsWeekRows(counts)).toEqual([
      { count: 23, line: "got details by DM from your comments" },
      { count: 5, line: "story mentions thanked" },
      { count: 2, line: "quiet leads followed up" },
    ]);
    expect(automationsWeekRows({ details: 0, storyThanks: 1, quietLeads: 1 })).toEqual([
      { count: 1, line: "story mention thanked" },
      { count: 1, line: "quiet lead followed up" },
    ]);
    expect(automationsWeekRows({ details: 0, storyThanks: 0, quietLeads: 0 })).toEqual([]);
  });

  it("is called Automations this week; My automations gets one line (11 Dec)", () => {
    expect(AUTOMATIONS_WEEK_TITLE).toBe("Automations this week");
    expect(automationsWeekLine({ details: 18, storyThanks: 4, quietLeads: 2 })).toBe(
      "This week · 18 got details by DM · 4 story mentions thanked · 2 quiet leads followed up",
    );
    expect(automationsWeekLine({ details: 0, storyThanks: 1, quietLeads: 0 })).toBe(
      "This week · 1 story mention thanked",
    );
    expect(automationsWeekLine({ details: 0, storyThanks: 0, quietLeads: 0 })).toBeNull();
  });
});
