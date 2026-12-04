import { describe, expect, it } from "vitest";
import { FREE_ACCOUNTS_LINE, FREE_SCHEDULE_LINE, freePostProblem } from "./hand-posting";

describe("freePostProblem (combined part 4, decision 6)", () => {
  it("Free may post now to its 1 account", () => {
    expect(freePostProblem({ onFree: true, when: "now", accounts: 1 })).toBeNull();
  });

  it("Free can't schedule, use the next free slot, repeat or change a planned post", () => {
    const scheduled = { error: FREE_SCHEDULE_LINE, field: "when" };
    expect(freePostProblem({ onFree: true, when: "later", accounts: 1 })).toEqual(scheduled);
    expect(freePostProblem({ onFree: true, when: "queue", accounts: 1 })).toEqual(scheduled);
    expect(freePostProblem({ onFree: true, when: "now", accounts: 1, repeat: true })).toEqual(
      scheduled,
    );
    expect(freePostProblem({ onFree: true, when: "now", accounts: 1, planned: true })).toEqual(
      scheduled,
    );
  });

  it("Free can't post to more than one account", () => {
    expect(freePostProblem({ onFree: true, when: "now", accounts: 2 })).toEqual({
      error: FREE_ACCOUNTS_LINE,
      field: "accounts",
    });
  });

  it("paid plans (and plan limits off) are never refused here", () => {
    expect(freePostProblem({ onFree: false, when: "later", accounts: 3, repeat: true })).toBeNull();
  });
});
