import { describe, expect, it } from "vitest";
import {
  clockWords,
  getKnownCardDue,
  dayParts,
  daysList,
  hoursRange,
  hoursWords,
  savedPostDecision,
  afterScheduleRun,
  paidForScheduling,
  scheduleDecision,
  scheduleTargets,
  savedPostsNeedMedia,
  addMediaWords,
  weekdayOf,
  whenWords,
} from "./next-posts";
import {
  addDays,
  DEFAULT_SLOTS,
  moveForward,
  oftenFromPosts,
  planTimes,
  spanDays,
} from "./next-posts-plan";

describe("the days as the screens say them", () => {
  it("names the weekday (0 = Monday) and the date tile", () => {
    expect(weekdayOf("2026-12-07")).toBe(0);
    expect(weekdayOf("2026-12-08")).toBe(1);
    expect(dayParts("2026-12-08")).toEqual({ weekday: "Tue", date: 8, month: "Dec" });
  });
  it("says the time and the day the success page lists", () => {
    expect(clockWords("07:30")).toBe("7:30 AM");
    expect(clockWords("12:00")).toBe("12:00 PM");
    expect(clockWords("00:15")).toBe("12:15 AM");
    expect(whenWords({ day: "2026-12-08", time: "07:30" })).toBe("Tue 8 Dec, 7:30 AM");
    expect(whenWords({ day: "2026-12-08", time: "07:30" }, false)).toBe("Tue 8 Dec");
  });
  it("lists the checkout page's days with the month once (board: Tue 8, Fri 11, Tue 15 Dec)", () => {
    expect(daysList(["2026-12-08", "2026-12-11", "2026-12-15"])).toBe("Tue 8, Fri 11, Tue 15 Dec");
    expect(daysList(["2026-12-29", "2027-01-01"])).toBe("Tue 29 Dec, Fri 1 Jan");
    expect(daysList([])).toBe("");
  });
});

describe("step 5's hours line", () => {
  const board = [
    { day: "2026-12-08", time: "07:30" },
    { day: "2026-12-11", time: "07:30" },
    { day: "2026-12-15", time: "08:00" },
  ];
  it("from the best times: the days and the hours (the board's line)", () => {
    expect(hoursWords(board, true)).toEqual({
      long: "Written by Worker Bee, at your best hours: Tuesday and Friday, 7–9 AM.",
      short: "At your best hours: Tue and Fri, 7–9 AM.",
    });
  });
  it("plain defaults are good hours, never your best hours", () => {
    expect(hoursWords(board, false).long).toBe("Written by Worker Bee, at good hours.");
    expect(hoursWords(board, false).short).toBe("At good hours.");
  });
  it("spans noon", () => {
    expect(hoursRange(["11:00", "12:30"])).toBe("11 AM–1 PM");
    expect(hoursRange(["18:00", "19:00"])).toBe("6–8 PM");
  });
});

describe("planning the 3 posts", () => {
  it("spreads them by how often the owner posts", () => {
    expect(spanDays("rarely")).toBe(14);
    expect(spanDays(null)).toBe(14);
    expect(spanDays("weekly")).toBe(10);
    expect(spanDays("most_days")).toBe(7);
  });

  it("rarely or unknown: about 2 weeks, on weekday mornings by default", () => {
    // Fri 4 Dec 2026.
    const t = planTimes({ today: "2026-12-04", often: null, slots: [] });
    expect(t).toEqual([
      { day: "2026-12-07", time: "08:00" }, // Sat 5 → Mon 7
      { day: "2026-12-14", time: "08:00" }, // Sat 12 → Mon 14
      { day: "2026-12-21", time: "08:00" }, // Sat 19 → Mon 21
    ]);
  });

  it("most days: about a week", () => {
    const t = planTimes({ today: "2026-12-07", often: "most_days", slots: DEFAULT_SLOTS });
    expect(t.map((x) => x.day)).toEqual(["2026-12-08", "2026-12-11", "2026-12-14"]);
  });

  it("weekly: about 10 days", () => {
    const t = planTimes({ today: "2026-12-07", often: "weekly", slots: DEFAULT_SLOTS });
    expect(t.map((x) => x.day)).toEqual(["2026-12-08", "2026-12-14", "2026-12-18"]);
  });

  it("uses the best slots' days and times, in order of preference", () => {
    const best = [
      { dayOfWeek: 1, hour: 7, minute: 30 }, // Tue 7:30
      { dayOfWeek: 4, hour: 7, minute: 30 }, // Fri 7:30
    ];
    const t = planTimes({ today: "2026-12-07", often: "most_days", slots: best });
    expect(t).toEqual([
      { day: "2026-12-08", time: "07:30" },
      { day: "2026-12-11", time: "07:30" },
      { day: "2026-12-15", time: "07:30" },
    ]);
  });

  it("never puts two on one day, even with a single good weekday", () => {
    const t = planTimes({
      today: "2026-12-07",
      often: "most_days",
      slots: [{ dayOfWeek: 1, hour: 9, minute: 0 }],
    });
    expect(t.map((x) => x.day)).toEqual(["2026-12-08", "2026-12-15", "2026-12-22"]);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("on payment, past times move to the next good slot", () => {
  const zone = "America/New_York";
  const times = [
    { day: "2026-12-08", time: "07:30" },
    { day: "2026-12-11", time: "07:30" },
    { day: "2026-12-15", time: "08:00" },
  ];

  it("keeps times still ahead", () => {
    const now = new Date("2026-12-04T15:00:00Z");
    const out = moveForward({ times, now, timeZone: zone, goodDays: [1, 4] });
    expect(out.map((o) => [o.day, o.time, o.moved])).toEqual([
      ["2026-12-08", "07:30", false],
      ["2026-12-11", "07:30", false],
      ["2026-12-15", "08:00", false],
    ]);
    expect(out[0].at.toISOString()).toBe("2026-12-08T12:30:00.000Z");
  });

  it("moves a passed one to the next good day, after the one before it", () => {
    // Wed 9 Dec, noon in New York: Tue 8 has passed.
    const now = new Date("2026-12-09T17:00:00Z");
    const out = moveForward({ times, now, timeZone: zone, goodDays: [1, 4] });
    expect(out.map((o) => [o.day, o.time, o.moved])).toEqual([
      ["2026-12-11", "07:30", true],
      ["2026-12-15", "07:30", true],
      ["2026-12-18", "08:00", true],
    ]);
  });

  it("moves a time within the hour, and any day will do without good days", () => {
    const now = new Date("2026-12-08T12:00:00Z"); // 7:00 AM in New York, post at 7:30
    const out = moveForward({ times: times.slice(0, 1), now, timeZone: zone, goodDays: [] });
    expect(out[0]).toMatchObject({ day: "2026-12-09", time: "07:30", moved: true });
  });
});

describe("one post each, by hand, without a card", () => {
  const fresh = { claimedAt: null, claim: null, postStatus: null };

  it("each saved post is free once without a card", () => {
    expect(savedPostDecision({ ...fresh, onFree: true })).toBe("free");
    expect(
      savedPostDecision({
        claimedAt: "2026-12-04T10:00:00Z",
        claim: "post_now",
        postStatus: "published",
        onFree: true,
      }),
    ).toBe("used");
  });

  it("is never sent twice: a claim without a known post counts as used", () => {
    expect(
      savedPostDecision({
        claimedAt: "2026-12-04T10:00:00Z",
        claim: "post_now",
        postStatus: null,
        onFree: true,
      }),
    ).toBe("used");
  });

  it("can go again when it never went out", () => {
    for (const postStatus of ["failed", "cancelled"]) {
      expect(
        savedPostDecision({
          claimedAt: "2026-12-04T10:00:00Z",
          claim: "post_now",
          postStatus,
          onFree: true,
        }),
      ).toBe("free");
    }
  });

  it("a scheduled one is taken; with a plan it's not counted", () => {
    expect(
      savedPostDecision({
        claimedAt: "2026-12-04T10:00:00Z",
        claim: "schedule",
        postStatus: "scheduled",
        onFree: false,
      }),
    ).toBe("used");
    expect(savedPostDecision({ ...fresh, onFree: false })).toBe("paid");
  });
});

describe("scheduling on payment, once", () => {
  it("schedules only on a paid plan, and only what isn't taken", () => {
    const fresh = { claimedAt: null, claim: null, postStatus: null };
    expect(scheduleDecision({ ...fresh, paid: false })).toBe("not_paid");
    expect(scheduleDecision({ ...fresh, paid: true })).toBe("schedule");
    expect(
      scheduleDecision({
        claimedAt: "x",
        claim: "schedule",
        postStatus: "scheduled",
        paid: true,
      }),
    ).toBe("done");
    expect(
      scheduleDecision({ claimedAt: "x", claim: "post_now", postStatus: "published", paid: true }),
    ).toBe("done");
    expect(
      scheduleDecision({ claimedAt: "x", claim: "schedule", postStatus: null, paid: true }),
    ).toBe("done");
    expect(
      scheduleDecision({ claimedAt: "x", claim: "schedule", postStatus: "failed", paid: true }),
    ).toBe("schedule");
  });

  it("a post the owner cancelled in Posts is done, never scheduled again (fix 5)", () => {
    expect(
      scheduleDecision({ claimedAt: "x", claim: "schedule", postStatus: "cancelled", paid: true }),
    ).toBe("done");
    expect(
      scheduleDecision({ claimedAt: "x", claim: "post_now", postStatus: "cancelled", paid: true }),
    ).toBe("done");
  });

  it("goes where words alone may go; Instagram and TikTok only with media", () => {
    const accounts = [
      { id: "ig", platform: "instagram", createdAt: "2026-12-01" },
      { id: "fb", platform: "facebook", createdAt: "2026-12-02" },
      { id: "tt", platform: "tiktok", createdAt: "2026-11-01" },
      { id: "li", platform: "linkedin", createdAt: "2026-12-03" },
    ];
    expect(scheduleTargets(accounts, false).map((a) => a.id)).toEqual(["fb", "li"]);
    expect(scheduleTargets(accounts, true).map((a) => a.id)).toEqual(["tt", "ig", "fb", "li"]);
  });

  it("TikTok-only: nowhere to schedule words (fix 5 skips it with a reason)", () => {
    const tt = [{ id: "tt", platform: "tiktok", createdAt: "2026-11-01" }];
    expect(scheduleTargets(tt, false)).toEqual([]);
    expect(afterScheduleRun("no_account")).toEqual({ action: "skip", reason: "no_text_platform" });
  });

  it("leaves out a platform whose text limit is below the post's length", () => {
    const accounts = [
      { id: "bs", platform: "bluesky", createdAt: "2026-12-01" },
      { id: "fb", platform: "facebook", createdAt: "2026-12-02" },
    ];
    expect(scheduleTargets(accounts, false, 900).map((a) => a.id)).toEqual(["fb"]);
    expect(scheduleTargets(accounts, false, 200).map((a) => a.id)).toEqual(["bs", "fb"]);
  });

  it("TikTok-only owners add a video to each; LinkedIn ones are scheduled like Facebook", () => {
    expect(savedPostsNeedMedia(["tiktok"])).toBe(true);
    expect(addMediaWords(["tiktok"])).toEqual({
      short: "Add a video to each, then post.",
      long: "Add a video to each, then post. TikTok needs one, so they don’t go out on their own.",
      button: "Add video",
    });
    expect(addMediaWords(["instagram"])?.short).toBe("Add a photo or video to each, then post.");
    expect(addMediaWords(["linkedin"])).toBeNull();
    expect(addMediaWords(["tiktok", "facebook"])).toBeNull();
    expect(addMediaWords([])).toBeNull();
  });
});

describe("Today's get-known card for busy owners", () => {
  const due = { path: "busy", want: "brand", setupDone: true, firstPostId: null };
  it("shows for a busy page that wants posts or to be known, after setup", () => {
    expect(getKnownCardDue(due)).toBe(true);
    expect(getKnownCardDue({ ...due, want: "engagement" })).toBe(true);
  });
  it("not for replies, the quiet path, before setup is done, or after the first post", () => {
    expect(getKnownCardDue({ ...due, want: "replies" })).toBe(false);
    expect(getKnownCardDue({ ...due, want: null })).toBe(false);
    expect(getKnownCardDue({ ...due, path: "quiet" })).toBe(false);
    expect(getKnownCardDue({ ...due, setupDone: false })).toBe(false);
    expect(getKnownCardDue({ ...due, firstPostId: "p1" })).toBe(false);
  });
});

describe("fix 5: scheduled however the owner pays", () => {
  const paid = ["solo", "business", "team"];
  const bill = (over: Partial<Parameters<typeof paidForScheduling>[0] & object> = {}) => ({
    status: "active",
    plan: "solo",
    first_paid_at: "2026-12-01T00:00:00Z",
    card_checked_at: "2026-12-01T00:00:00Z",
    ...over,
  });
  it("a live paid plan, from anywhere (plan page, menu, HighLevel, promotion)", () => {
    expect(paidForScheduling(bill(), paid)).toBe("paid");
    expect(paidForScheduling(bill({ plan: "team" }), paid)).toBe("paid");
    expect(paidForScheduling(bill({ status: "past_due" }), paid)).toBe("paid");
    expect(paidForScheduling(bill({ status: "trialing", first_paid_at: null }), paid)).toBe("paid");
  });
  it("a free month waits for its card check; a refused card has no plan", () => {
    expect(paidForScheduling(bill({ status: "trialing", card_checked_at: null }), paid)).toBe(
      "card",
    );
    // A refused card cancels the free month: no status, no plan.
    expect(paidForScheduling(bill({ status: null, plan: null }), paid)).toBe("not_paid");
  });
  it("not on Free, no bill, an ended plan, or a free month whose first charge failed", () => {
    expect(paidForScheduling(null, paid)).toBe("not_paid");
    expect(paidForScheduling(bill({ plan: "free" }), paid)).toBe("not_paid");
    expect(paidForScheduling(bill({ status: "canceled" }), paid)).toBe("not_paid");
    expect(paidForScheduling(bill({ status: "past_due", first_paid_at: null }), paid)).toBe(
      "not_paid",
    );
  });
  it("a business with nowhere to post words is skipped so it never holds the queue", () => {
    expect(afterScheduleRun("no_account")).toEqual({ action: "skip", reason: "no_text_platform" });
    expect(afterScheduleRun("ran")).toEqual({ action: "keep" });
    expect(afterScheduleRun("not_paid")).toEqual({ action: "keep" });
  });
});

describe("how often they post, from the read (5 Dec)", () => {
  it("reads the posting history", () => {
    expect(oftenFromPosts(null)).toBeNull();
    expect(oftenFromPosts(undefined)).toBeNull();
    expect(oftenFromPosts(0)).toBe("rarely");
    expect(oftenFromPosts(3)).toBe("rarely");
    expect(oftenFromPosts(4)).toBe("weekly");
    expect(oftenFromPosts(19)).toBe("weekly");
    expect(oftenFromPosts(20)).toBe("most_days");
  });
});
