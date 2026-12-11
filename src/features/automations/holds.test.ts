import { describe, expect, it } from "vitest";
import { holdNote, toHold, toRestore, type Hold, type Switchable } from "./holds";

const sw = (id: string, on: boolean, accountId: string | null = "acc_ig"): Switchable => ({
  kind: "comment",
  id,
  on,
  accountId,
});
const hold = (id: string, reason: Hold["reason"], fact: Hold["fact"] = null): Hold => ({
  kind: "comment",
  automationId: id,
  reason,
  socialAccountId: reason === "disconnected" ? "sa1" : null,
  fact,
  factValue: fact ? "x.com" : null,
});

describe("toHold: which automations a new hold covers", () => {
  it("holds the ones on, never one the owner switched off", () => {
    const r = toHold([sw("a", true), sw("b", false)], [], () => true);
    expect(r.hold.map((s) => s.id)).toEqual(["a"]);
    expect(r.switchOff.map((s) => s.id)).toEqual(["a"]);
  });
  it("also holds one already held for another reason (it was on), without switching it again", () => {
    const r = toHold([sw("a", false), sw("b", false)], [hold("a", "disconnected")], () => true);
    expect(r.hold.map((s) => s.id)).toEqual(["a"]);
    expect(r.switchOff).toEqual([]);
  });
  it("keeps to its scope (one account)", () => {
    const r = toHold(
      [sw("a", true, "acc_ig"), sw("b", true, "acc_fb")],
      [],
      (s) => s.accountId === "acc_fb",
    );
    expect(r.hold.map((s) => s.id)).toEqual(["b"]);
  });
});

describe("toRestore: which go back on", () => {
  it("one whose only hold is lifted goes back on", () => {
    const all = [hold("a", "paused"), hold("b", "paused")];
    expect(toRestore(all, all)).toEqual([
      { kind: "comment", id: "a" },
      { kind: "comment", id: "b" },
    ]);
  });
  it("one still held for another reason stays off", () => {
    const all = [hold("a", "paused"), hold("a", "disconnected"), hold("b", "paused")];
    const lifted = all.filter((h) => h.reason === "paused");
    expect(toRestore(all, lifted)).toEqual([{ kind: "comment", id: "b" }]);
  });
  it("two removed facts: back on only when both are back", () => {
    const all = [hold("a", "fact_removed", "menu"), hold("a", "fact_removed", "menu_photo")];
    expect(toRestore(all, [all[0]!])).toEqual([]);
    expect(toRestore(all, all)).toEqual([{ kind: "comment", id: "a" }]);
  });
});

describe("holdNote: the card's line", () => {
  it("a disconnected account comes first, with Reconnect", () => {
    expect(holdNote([hold("a", "paused"), hold("a", "disconnected")], "instagram")).toEqual({
      line: "Paused: Instagram disconnected",
      action: "Reconnect",
      href: "/settings/accounts",
    });
  });
  it("a removed fact says which", () => {
    expect(holdNote([hold("a", "fact_removed", "booking")], "facebook")?.line).toBe(
      "Paused: Booking link removed from Business info",
    );
    expect(holdNote([hold("a", "fact_removed", "menu_photo")], "facebook")?.line).toBe(
      "Paused: Menu photo removed from Business info",
    );
  });
  it("the owner's own pause", () => {
    expect(holdNote([hold("a", "paused")], "instagram")).toEqual({
      line: "Paused: all automations paused",
      action: "Turn back on",
      href: "/teach",
    });
  });
  it("none held: no line", () => {
    expect(holdNote([], "instagram")).toBeNull();
  });
});
