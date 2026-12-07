import { describe, expect, it } from "vitest";
import { PLANS } from "./plans";
import { soloLock, soloLocks } from "./solo-locks";

describe("soloLocks (combined part 4, Walter's On Solo rows)", () => {
  it("Free shows Auto-reply and One post, every account locked", () => {
    expect(soloLocks(PLANS.free).map((l) => l.title)).toEqual([
      "Auto-reply",
      "One post, every account",
    ]);
  });

  it("Solo and up lock nothing", () => {
    expect(soloLocks(PLANS.solo)).toEqual([]);
    expect(soloLocks(PLANS.business)).toEqual([]);
    expect(soloLocks(PLANS.team)).toEqual([]);
  });

  it("follows the plans config: a Free with auto-reply on staff's say-so drops that row", () => {
    const free = { ...PLANS.free, features: { ...PLANS.free.features, autoReply: true } };
    expect(soloLocks(free).map((l) => l.key)).toEqual(["everywhere"]);
    expect(soloLocks({ ...PLANS.free, accounts: 2 }).map((l) => l.key)).toEqual(["autoReply"]);
  });

  it("each place's lock has Walter's words", () => {
    expect(soloLock("autoReply").line).toBe("Answers the easy ones while you work");
    expect(soloLock("everywhere").line).toBe("Write it once, schedule it everywhere");
  });
});
