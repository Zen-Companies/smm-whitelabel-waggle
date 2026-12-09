import { describe, expect, it } from "vitest";
import { waitingGroups } from "./answer-queue";

const now = new Date("2026-12-02T12:00:00Z");
const inH = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();

describe("waitingGroups", () => {
  it("groups by platform, soonest-closing DM first, with names and hours", () => {
    const groups = waitingGroups(
      [
        { platform: "tiktok", kind: "comment", author: "Ana", closesAt: null },
        { platform: "instagram", kind: "dm", author: "Liam Reed", closesAt: inH(9) },
        { platform: "instagram", kind: "dm", author: "Carlo", closesAt: inH(2.5) },
        { platform: "instagram", kind: "comment", author: "Bea", closesAt: null },
      ],
      now,
    );
    expect(groups).toEqual([
      {
        platform: "instagram",
        dms: 2,
        closeSoon: [
          { author: "Carlo", hours: 3 },
          { author: "Liam", hours: 9 },
        ],
        comments: 1,
      },
      { platform: "tiktok", dms: 0, closeSoon: [], comments: 1 },
    ]);
  });

  it("leaves out DMs past their 24 hours, and platforms with nothing left", () => {
    expect(
      waitingGroups([{ platform: "facebook", kind: "dm", author: "Tom", closesAt: inH(-1) }], now),
    ).toEqual([]);
  });
});
