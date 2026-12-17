import { describe, expect, it } from "vitest";
import type { ThingView } from "./day";
import { businessKindOf, kindFromWords, placeOf, sceneOf, signLines } from "./place";

const thing = (over: Partial<ThingView>): ThingView => ({
  id: "1",
  kind: "link",
  label: "x.com",
  state: "read",
  items: 1,
  thumbs: [],
  old: false,
  ...over,
});
const nobody = { name: null, kind: null };

describe("which place a business gets", () => {
  it.each([
    ["food", "shop"],
    ["shop", "shop"],
    ["beauty", "salon"],
    ["health", "clinic"],
    ["fitness", "gym"],
    ["services", "van"],
    ["realestate", "house"],
    ["online", "desk"],
    ["other", "shop"],
    [null, "shop"],
  ])("%s → %s", (kind, place) => expect(placeOf(kind)).toBe(place));

  it.each([
    ["I'm a plumber in Austin", "services"],
    ["House cleaning", "services"],
    ["wedding photographer", "online"],
    ["photo studio and photography", "online"],
    ["business coach", "online"],
    ["hair salon", "beauty"],
    ["dental clinic", "health"],
    ["yoga", "fitness"],
    ["realtor", "realestate"],
    ["bakery", "food"],
    ["we make things", null],
  ])("the words “%s” → %s", (words, kind) => expect(kindFromWords(words)).toBe(kind));

  it("the first thing that says it wins, and a made-up kind is nobody's", () => {
    const t = (kind: string | null) => ({
      id: "1",
      kind: "link" as const,
      label: "x",
      found: { kind },
    });
    expect(businessKindOf([t(null), t("services"), t("food")])).toBe("services");
    expect(businessKindOf([t("castle")])).toBeNull();
  });
});

describe("the picture", () => {
  it("is the quiet street until something is read", () => {
    expect(sceneOf([], nobody)).toBeNull();
    expect(sceneOf([thing({ state: "reading" }), thing({ state: "failed" })], nobody)).toBeNull();
  });

  it("a link lights it up and puts the name on the sign", () => {
    expect(sceneOf([thing({})], { name: "Bright Plumbing", kind: "services" })).toEqual({
      place: "van",
      name: "Bright Plumbing",
      photos: [],
      board: false,
      note: false,
      at: "sign",
      from: null,
    });
  });

  it("each thing has its place, 3 photos at most, and the bee is at the last one", () => {
    const s = sceneOf(
      [
        thing({}),
        thing({ kind: "photos", thumbs: ["a", "b"] }),
        thing({ kind: "photos", thumbs: ["c", "d"] }),
        thing({ kind: "words" }),
        thing({ kind: "file" }),
        thing({ kind: "file", state: "reading" }),
      ],
      nobody,
    );
    expect(s).toMatchObject({
      photos: ["a", "b", "c"],
      board: true,
      note: true,
      at: "board",
      from: "note",
    });
  });

  it("a photo of a price list fills the board; their AI's answer is a note", () => {
    expect(sceneOf([thing({ kind: "photos" })], nobody)).toMatchObject({ board: true, photos: [] });
    expect(sceneOf([thing({ kind: "ai" })], nobody)).toMatchObject({ note: true });
  });
});

describe("the name on the sign", () => {
  const box = { width: 264, height: 46, size: 24 };
  it("is big when it's short, smaller when it's longer", () => {
    expect(signLines("Lift Studio", box)).toEqual({ lines: ["Lift Studio"], size: 24 });
    expect(signLines("Harbour Bean Coffee House", box).size).toBeLessThan(24);
  });
  it("takes two lines, then … only when it must", () => {
    const two = signLines("The Old Harbour Family Dental Practice", box);
    expect(two.lines).toHaveLength(2);
    expect(two.lines.join(" ")).toBe("The Old Harbour Family Dental Practice");
    expect(signLines("x".repeat(90), box).lines[0]).toMatch(/…$/);
  });
  it("never goes over the edge", () => {
    for (const n of [
      "A",
      "Mia Cole Photo",
      "Supercalifragilistic Plumbing & Heating Services LLC",
    ]) {
      const { lines, size } = signLines(n, box);
      for (const l of lines) expect([...l].length * size * 0.56).toBeLessThanOrEqual(264);
    }
  });
});
