import { describe, expect, it } from "vitest";
import { WORKER_BEE_LINE } from "./popup-copy";
import { AUTO_REPLY_BULLET, ordinal, WORKER_BEE_BULLET, workerBeeFirst } from "./plans";

describe("workerBeeFirst", () => {
  it("puts Worker Bee's line first in place of replying on its own", () => {
    expect(
      workerBeeFirst(["3 platforms", "About 300 AI replies a month", AUTO_REPLY_BULLET]),
    ).toEqual([WORKER_BEE_BULLET, "3 platforms", "About 300 AI replies a month"]);
  });

  it("leaves a plan without it as it is", () => {
    const free = ["1 platform, no add-ons", "You approve every reply"];
    expect(workerBeeFirst(free)).toBe(free);
  });

  it("says it in the pop-up's words", () => {
    expect(WORKER_BEE_BULLET).toBe(`Worker Bee ${WORKER_BEE_LINE}`);
  });
});

describe("ordinal", () => {
  it("reads as a place", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
    ]);
  });
});
