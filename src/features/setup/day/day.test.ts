import { describe, expect, it } from "vitest";
import {
  addedCurrency,
  conflictsOf,
  dayTitle,
  EXCEL_TYPE,
  filesProblem,
  fileTypeOf,
  findingsOf,
  foundRows,
  fitLines,
  knowTitle,
  lineHeading,
  linesOf,
  onItsOwnLine,
  rememberLine,
  settleConflict,
  shownLines,
  thingName,
  type FactRow,
  type LineView,
  type ThingFacts,
} from "./day";

const thing = (id: string, over: Partial<ThingFacts> = {}): ThingFacts => ({
  id,
  kind: "file",
  label: `${id}.pdf`,
  found: {},
  ...over,
});
const fact = (id: string, thingId: string | null, over: Partial<FactRow> = {}): FactRow => ({
  id,
  title: "Prices",
  content: "Birthday cake: $45",
  kind: "price",
  thingId,
  ...over,
});

describe("filesProblem", () => {
  const photo = { type: "image/jpeg", size: 1000 };
  it("photos and PDFs only, each in its own place", () => {
    expect(filesProblem("photos", [photo], 0)).toBeNull();
    expect(filesProblem("file", [{ type: "application/pdf", size: 1000 }], 0)).toBeNull();
    expect(filesProblem("file", [photo], 0)).toBe("type");
    expect(filesProblem("photos", [{ type: "image/heic", size: 10 }], 0)).toBe("type");
  });
  it("10 MB each, 10 things in all, photos counted one by one", () => {
    expect(filesProblem("photos", [{ ...photo, size: 10 * 1024 * 1024 + 1 }], 0)).toBe("size");
    expect(filesProblem("photos", [photo, photo, photo], 7)).toBeNull();
    expect(filesProblem("photos", [photo, photo, photo], 8)).toBe("full");
  });
});

describe("fileTypeOf: browsers name the same file differently", () => {
  const of = (name: string, type = "") => fileTypeOf({ name, type });
  it("by its ending first, whatever the browser calls it", () => {
    expect(of("prices.csv", "application/vnd.ms-excel")).toEqual({
      kind: "file",
      type: "text/csv",
    });
    expect(of("Prices.XLSX")).toEqual({ kind: "file", type: EXCEL_TYPE });
    expect(of("cake.jpeg", "image/jpeg")).toEqual({ kind: "photos", type: "image/jpeg" });
    expect(of("scan", "application/pdf")).toEqual({ kind: "file", type: "application/pdf" });
  });
  it("old Word and Excel are known, to say what to do; anything else isn't ours", () => {
    expect(of("old-menu.doc", "application/msword")?.kind).toBe("file");
    expect(of("old.xls")?.type).toBe(of("old.doc")?.type);
    for (const name of ["photo.heic", "macro.docm", "menu.pages", "setup.exe", "docx"]) {
      expect(of(name)).toBeNull();
    }
  });
});

describe("fitLines", () => {
  it("whole lines only: never half a price", () => {
    expect(fitLines("Cake: $45\nCupcakes: $300", 22)).toBe("Cake: $45");
    expect(fitLines("Cake: $45", 22)).toBe("Cake: $45");
  });
});

describe("findingsOf: only what was really found", () => {
  it("the board's five, in its words", () => {
    const things = [
      thing("t1", {
        found: {
          name: "Sweet Bee Cakes",
          place: "Austin",
          priced: "cakes",
          tone: "warm and short",
        },
      }),
    ];
    const prices = Array.from({ length: 14 }, (_, i) => `Cake ${i}: $${40 + i}`).join("\n");
    const said = findingsOf(things, [
      fact("f1", "t1", { content: prices }),
      fact("f2", "t1", { title: "Ordering", content: "Order 3 days ahead", kind: "answer" }),
      fact("f3", "t1", { title: "Pickup", content: "Pickup only", kind: "answer" }),
    ]).map((f) => `[${f.strong}]${f.rest}`);
    expect(said).toEqual([
      "[Sweet Bee Cakes] in Austin",
      "[14 cakes] with prices",
      "[Order 3 days ahead]",
      "[Pickup only]",
      "[How you talk:] warm and short",
    ]);
  });
  it("nothing found: nothing said", () => {
    expect(findingsOf([thing("t1")], [])).toEqual([]);
  });
  it("a question keeps its question; fixing edits the fact itself", () => {
    const [f] = findingsOf(
      [thing("t1")],
      [fact("f1", "t1", { title: "Do you deliver?", content: "Yes, in town.", kind: "answer" })],
    );
    expect(f).toEqual({
      ref: "f1",
      strong: "Do you deliver?",
      rest: " Yes, in town.",
      value: "Yes, in town.",
    });
  });
});

describe("two things disagree: ask once, never pick", () => {
  const things = [thing("list"), thing("site", { kind: "link", label: "sweetbee.com" })];
  const facts = [
    fact("f1", "list", { content: "Birthday cake: $45\nCupcakes: $3" }),
    fact("f2", "site", { content: "Birthday cakes: from $40\nCupcakes: 3" }),
  ];
  it("a price, with where each one came from", () => {
    expect(conflictsOf(things, facts)).toEqual([
      {
        key: "price:birthday cake",
        kind: "price",
        about: "For a birthday cake",
        options: [
          { factId: "f1", label: "$45, from your price list" },
          { factId: "f2", label: "from $40, from your website" },
        ],
      },
    ]);
  });
  it("the one picked stays; the other loses only that line, and asking is over", () => {
    const [c] = conflictsOf(things, facts);
    const changes = settleConflict(c!, "f1", facts);
    expect(changes).toEqual([{ id: "f2", content: "Cupcakes: 3" }]);
    const after = facts.map((f) => ({
      ...f,
      content: changes.find((x) => x.id === f.id)?.content ?? f.content,
    }));
    expect(conflictsOf(things, after)).toEqual([]);
  });
  it("a fact left with nothing goes", () => {
    const only = [facts[0]!, fact("f2", "site", { content: "Birthday cake: $40" })];
    expect(settleConflict(conflictsOf(things, only)[0]!, "f1", only)).toEqual([
      { id: "f2", content: null },
    ]);
  });
  it("one thing with sizes, or the same thing twice, isn't a disagreement", () => {
    expect(
      conflictsOf(things, [
        fact("f1", "list", { content: "Cake: $45\nCake: $60" }),
        fact("f2", "site", { content: "Cake: $45" }),
      ]),
    ).toEqual([]);
  });
  it("what the owner told Waggle themselves isn't weighed against it", () => {
    expect(conflictsOf(things, [facts[0]!, { ...facts[1]!, thingId: null }])).toEqual([]);
  });
  it("hours: written differently is fine, different days or times are asked", () => {
    const h = (id: string, t: string, content: string) =>
      fact(id, t, { title: "Opening hours", content, kind: "hours" });
    expect(
      conflictsOf(things, [
        h("a", "list", "Mon-Fri 9am-5pm"),
        h("b", "site", "Mon–Fri 9:00am to 5pm"),
      ]),
    ).toEqual([]);
    const two = [h("a", "list", "Mon-Fri 9am-5pm"), h("b", "site", "Mon-Sat 9am-5pm")];
    const [c] = conflictsOf(things, two);
    expect(c).toMatchObject({ key: "hours", about: null });
    expect(settleConflict(c!, "b", two)).toEqual([{ id: "a", content: null }]);
  });
  it("two files are told apart by name", () => {
    const two = [thing("old"), thing("new")];
    const [c] = conflictsOf(two, [
      fact("f1", "old", { content: "Cake: $40" }),
      fact("f2", "new", { content: "Cake: $45" }),
    ]);
    expect(c!.options.map((o) => o.label)).toEqual(["$40, from old.pdf", "$45, from new.pdf"]);
  });
});

describe("linesOf: the plan as a day", () => {
  const q = (text: string, channel: "message" | "comment", at: "morning" | "midday" | "night") => ({
    text,
    channel,
    at,
  });
  it("5 lines: message, comment, post, needs you, night message", () => {
    const lines = linesOf({
      questions: [
        q("Do you do birthday cakes?", "message", "morning"),
        q("how much??", "comment", "midday"),
        q("How early do I need to order?", "message", "night"),
      ],
      needsYou: "Do you make gluten-free?",
      postIdea: "Custom birthday cakes",
    });
    expect(lines.map((l) => [l.slot, l.channel, l.needsOwner])).toEqual([
      ["morning", "message", false],
      ["midday", "comment", false],
      ["afternoon", "post", false],
      ["evening", "message", true],
      ["night", "message", false],
    ]);
  });
  it("a few words: a shorter day", () => {
    expect(
      linesOf({
        questions: [q("Do you make cakes?", "message", "morning")],
        needsYou: "How much is one?",
        postIdea: null,
      }).map((l) => l.slot),
    ).toEqual(["morning", "evening"]);
  });
  it("two for the same time: the second finds room; never two lines at once", () => {
    const lines = linesOf({
      questions: [
        q("a", "message", "morning"),
        q("b", "message", "morning"),
        q("c", "message", "midday"),
        q("d", "message", "midday"),
      ],
      needsYou: null,
      postIdea: null,
    });
    expect(lines.map((l) => [l.slot, l.question])).toEqual([
      ["morning", "a"],
      ["midday", "c"],
      ["night", "b"],
    ]);
  });
});

describe("words", () => {
  it("the day, the business and the headings, as on the board", () => {
    expect(dayTitle(6)).toBe("Your Saturday with Waggle");
    expect(knowTitle("Sweet Bee Cakes")).toBe("Getting to know Sweet Bee Cakes");
    expect(thingName({ kind: "words", label: "No wedding cakes, sorry!" })).toBe(
      "“No wedding cakes, sorry!”",
    );
    expect(rememberLine(6)).toBe("Waggle also remembers the 6 things you showed it");
    const h = (slot: LineView["slot"], channel: LineView["channel"], needsOwner = false) =>
      lineHeading({ slot, channel, needsOwner }, true);
    expect(h("morning", "message")).toBe("Message from Ana");
    expect(h("midday", "comment")).toBe("Comment on your photo");
    expect(h("afternoon", "post")).toBe("Your next post");
    expect(h("night", "message")).toBe("Message, while you slept");
    // A gap in the morning is the owner's too (4b).
    expect(h("morning", "message", true)).toBe("Needs you");
  });
  it("a currency the owner never gave is caught", () => {
    expect(addedCurrency("From $45", ["Cakes from 45"])).toBe(true);
    expect(addedCurrency("From $45", ["Cakes from $45"])).toBe(false);
  });
  it("on its own, a reply the owner should check first isn't answered: it needs them", () => {
    const line = { reply: "Yes!", needsOwner: false, checkFirst: true } as LineView;
    expect(onItsOwnLine(line)).toMatchObject({ reply: null, needsOwner: true });
    expect(onItsOwnLine({ ...line, checkFirst: false }).reply).toBe("Yes!");
  });
  it("a line that couldn't be written is left out", () => {
    const line = (state: LineView["state"]) => ({ state }) as LineView;
    expect(shownLines([line("ready"), line("failed"), line("writing")])).toHaveLength(2);
  });
});

describe("Getting to know… stays on one screen", () => {
  const facts = ["answer", "hours", "contact", "price", "answer"].map((kind, i) => ({
    id: `f${i}`,
    title: kind,
    content: `${kind} ${i}`,
    kind,
    thingId: "t1",
  }));
  const t = { id: "t1", kind: "ai" as const, label: "x", found: { name: "Bee", tone: "warm" } };
  it("prices, hours and contact come before the answers, between the name and how they talk", () => {
    expect(findingsOf([t], facts).map((f) => f.ref)).toEqual([
      "name",
      "f3",
      "f1",
      "f2",
      "f0",
      "f4",
      "tone",
    ]);
  });
  it("all of them when they fit in 5 rows, else 4 and how many more", () => {
    const some = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ ref: `${i}`, strong: "", rest: "", value: "" }));
    expect(foundRows([])).toEqual({ first: [], more: 0, steps: 0 });
    expect(foundRows(some(5))).toMatchObject({ more: 0, steps: 5 });
    const many = foundRows(some(40));
    expect(many).toMatchObject({ more: 36, steps: 5 });
    expect(many.first).toHaveLength(4);
  });
});
