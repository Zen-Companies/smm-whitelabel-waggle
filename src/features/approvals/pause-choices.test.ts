import { describe, expect, it } from "vitest";
import { PAUSE_BUTTON, pauseChoices, pauseState } from "./pause-choices";

describe("Pause all replies: three choices (decision 11)", () => {
  it("the state from the two switches", () => {
    expect(pauseState({ replies: false, automations: false })).toBe("none");
    expect(pauseState({ replies: true, automations: false })).toBe("replies");
    expect(pauseState({ replies: false, automations: true })).toBe("automations");
    expect(pauseState({ replies: true, automations: true })).toBe("everything");
  });
  it("the button says what's paused", () => {
    expect(PAUSE_BUTTON.none).toBe("Pause all replies");
    expect(PAUSE_BUTTON.replies).toBe("Replies paused");
    expect(PAUSE_BUTTON.automations).toBe("Automations paused");
    expect(PAUSE_BUTTON.everything).toBe("Everything paused");
  });
  it("nothing paused: Everything / Only Waggle's replies / Only automations", () => {
    expect(pauseChoices("none").map((c) => [c.label, c.replies, c.automations])).toEqual([
      ["Everything", true, true],
      ["Only Waggle's replies", true, false],
      ["Only automations", false, true],
    ]);
  });
  it("on the Automations page (11 Dec): Only automations first, the same words", () => {
    expect(pauseChoices("none", "automations").map((c) => [c.label, c.hint])).toEqual([
      ["Only automations", "Waggle keeps replying."],
      ["Only Waggle's replies", "Automations keep working."],
      ["Everything", "Nothing is sent until you turn it back on."],
    ]);
    expect(pauseChoices("everything", "automations")[0].label).toBe("Only automations");
    expect(pauseChoices("automations", "automations")).toEqual(pauseChoices("automations"));
    expect(pauseChoices("replies", "automations")).toEqual(pauseChoices("replies"));
  });
  it("everything paused: turning back on works the same way", () => {
    expect(pauseChoices("everything").map((c) => [c.label, c.replies, c.automations])).toEqual([
      ["Everything", false, false],
      ["Only Waggle's replies", false, true],
      ["Only automations", true, false],
    ]);
  });
  it("one paused: turn it back on, or pause the other too", () => {
    expect(pauseChoices("replies").map((c) => [c.replies, c.automations])).toEqual([
      [false, false],
      [true, true],
    ]);
    expect(pauseChoices("automations").map((c) => [c.label, c.replies, c.automations])).toEqual([
      ["Turn automations back on", false, false],
      ["Pause Waggle's replies too", true, true],
    ]);
  });
  it("every choice changes something", () => {
    for (const state of ["none", "replies", "automations", "everything"] as const) {
      for (const c of pauseChoices(state)) {
        expect(pauseState(c)).not.toBe(state);
      }
    }
  });
});
