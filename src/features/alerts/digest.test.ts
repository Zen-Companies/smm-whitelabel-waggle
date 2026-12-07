import { describe, expect, it } from "vitest";
import {
  composeDigest,
  digestDue,
  digestLine,
  groupByPerson,
  IMMEDIATE_KINDS,
  inQuietHours,
} from "./digest";

const ctx = { businessName: "Harbour Bean", appUrl: "https://app.test" };
const esc = (itemId: string, authorName: string, platform = "instagram") =>
  digestLine(
    {
      kind: "escalation",
      itemId,
      itemKind: "dm",
      platform,
      authorName,
      category: null,
      status: "escalated",
      reason: "complaint",
    },
    ctx.appUrl,
  )!;

describe("digestDue", () => {
  const now = new Date("2026-11-18T10:00:00Z");
  it("waits the full interval from the oldest entry", () => {
    expect(digestDue(new Date("2026-11-18T09:01:00Z"), "hourly", now)).toBe(false);
    expect(digestDue(new Date("2026-11-18T09:00:00Z"), "hourly", now)).toBe(true);
    expect(digestDue(new Date("2026-11-18T08:30:00Z"), "two_hours", now)).toBe(false);
    expect(digestDue(new Date("2026-11-18T08:00:00Z"), "two_hours", now)).toBe(true);
    expect(digestDue(now, "now", now)).toBe(true);
  });
});

describe("summaries", () => {
  it("lost connections and RCS news never wait", () => {
    expect(IMMEDIATE_KINDS.has("disconnect")).toBe(true);
    expect(IMMEDIATE_KINDS.has("rcs_status")).toBe(true);
    expect(IMMEDIATE_KINDS.has("escalation")).toBe(false);
  });

  it("one block per person, however many messages they sent", () => {
    const blocks = groupByPerson([
      esc("1", "Ana Cruz"),
      esc("2", "ana cruz"),
      esc("3", "Ana Cruz", "facebook"),
      esc("4", "Ben Ortiz"),
    ]);
    expect(blocks.map((b) => b.person)).toEqual(["Ana Cruz", "Ben Ortiz"]);
    expect(blocks[0].places).toEqual(["Instagram DM", "Facebook DM"]);
    expect(blocks[0].lines).toHaveLength(3);
    expect(blocks[0].href).toBe("https://app.test/inbox/items/3");
  });

  it("the email: who, where, why and links; never message text", () => {
    const email = composeDigest(
      [
        esc("1", "Ana Cruz"),
        esc("2", "Ana Cruz"),
        digestLine({ kind: "draft_waiting", count: 2 }, ctx.appUrl)!,
        esc("3", "<b>Ben</b>", "google"),
      ],
      ctx,
    );
    expect(email.subject).toBe("Harbour Bean: 2 people need you");
    expect(email.text).toContain("Ana Cruz (Instagram DM)");
    expect(email.text).toContain("2× It looks like a complaint.");
    expect(email.text).toContain("2 replies are waiting for your OK");
    expect(email.text).toContain("https://app.test/settings/notifications");
    expect(email.html).toContain("waggle<span");
    expect(email.html).toContain("&lt;b&gt;Ben&lt;/b&gt;");
    expect(email.html).toContain("email");
  });

  it("lost connections have no summary line", () => {
    expect(
      digestLine({ kind: "disconnect", platform: "instagram", username: "x" }, ctx.appUrl),
    ).toBeNull();
  });
});

describe("toned down (7 Dec): twice a day and quiet hours", () => {
  const ny = "America/New_York"; // UTC-5 in December
  it("twice a day sends after 8 AM and after 5 PM local, once per slot", () => {
    // 10:00 local: 8 AM passed since 7:30 local → due; since 8:30 local → not yet (5 PM next).
    expect(
      digestDue(
        new Date("2026-12-07T12:30:00Z"),
        "twice_daily",
        new Date("2026-12-07T15:00:00Z"),
        ny,
      ),
    ).toBe(true);
    expect(
      digestDue(
        new Date("2026-12-07T13:30:00Z"),
        "twice_daily",
        new Date("2026-12-07T15:00:00Z"),
        ny,
      ),
    ).toBe(false);
    // 5:05 PM local: what came in at noon goes now.
    expect(
      digestDue(
        new Date("2026-12-07T17:00:00Z"),
        "twice_daily",
        new Date("2026-12-07T22:05:00Z"),
        ny,
      ),
    ).toBe(true);
  });
  it("nothing goes out between 9 PM and 7 AM local; it waits for the morning", () => {
    expect(inQuietHours(new Date("2026-12-08T03:00:00Z"), ny)).toBe(true); // 10 PM
    expect(inQuietHours(new Date("2026-12-08T11:30:00Z"), ny)).toBe(true); // 6:30 AM
    expect(inQuietHours(new Date("2026-12-08T12:00:00Z"), ny)).toBe(false); // 7 AM
    expect(
      digestDue(new Date("2026-12-08T01:00:00Z"), "hourly", new Date("2026-12-08T04:00:00Z"), ny),
    ).toBe(false);
    expect(
      digestDue(new Date("2026-12-08T01:00:00Z"), "hourly", new Date("2026-12-08T12:01:00Z"), ny),
    ).toBe(true);
    // Overnight entries on twice a day go at 8 AM, not 7.
    expect(
      digestDue(
        new Date("2026-12-08T04:00:00Z"),
        "twice_daily",
        new Date("2026-12-08T12:30:00Z"),
        ny,
      ),
    ).toBe(false);
    expect(
      digestDue(
        new Date("2026-12-08T04:00:00Z"),
        "twice_daily",
        new Date("2026-12-08T13:00:00Z"),
        ny,
      ),
    ).toBe(true);
  });
  it("right away is never held, not even at night", () => {
    expect(
      digestDue(new Date("2026-12-08T04:00:00Z"), "now", new Date("2026-12-08T04:00:00Z"), ny),
    ).toBe(true);
  });
});
