import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_SNAPSHOT, type DaySnapshot, type LineView, type ThingView } from "./day";

vi.mock("./actions", () => ({}));
const speech = { supported: false, listening: false, problem: null };
vi.mock("./speech", () => ({ useSpeech: () => speech }));
vi.mock("next/link", () => ({
  default: (p: Record<string, unknown>) => createElement("a", p as never),
}));
const { DayDesk } = await import("./day-desk");
const { DayPart } = await import("./day-part");
const { DayScene } = await import("./place-art");
const { LearnPart } = await import("./learn-part");
const { ShowPart } = await import("./show-part");
const { DayPostCard } = await import("./post-card");

// The screens say the board's words (RDayWithWaggle, approved 17 Dec).
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, "|")
    .replace(/&#x27;/g, "'")
    .replace(/\|+/g, "|");
const none = () => undefined;
const line = (over: Partial<LineView>): LineView => ({
  id: over.slot ?? "morning",
  slot: "morning",
  channel: "message",
  question: "Do you do birthday cakes?",
  reply: "Yes! From $45.",
  state: "ready",
  needsOwner: false,
  checkFirst: false,
  told: null,
  sent: false,
  approved: false,
  photo: null,
  ...over,
});

describe("4 · the day", () => {
  const lines = [
    line({ sent: true }),
    line({ slot: "midday", channel: "comment", question: "how much??" }),
    line({ slot: "afternoon", channel: "post", reply: "Cakes from $45.", photo: "https://x/p" }),
    line({ slot: "evening", question: "Gluten-free?", reply: null, needsOwner: true }),
    line({ slot: "night", question: "How early?", reply: "3 days!" }),
  ];
  const day = (mode: "ask" | "own", over: { lines?: LineView[]; timeUp?: boolean } = {}) =>
    text(
      renderToStaticMarkup(
        createElement(DayPart, {
          day: { weekday: 6, lines: over.lines ?? lines },
          mode,
          timeUp: over.timeUp ?? false,
          busy: null,
          error: null,
          scene: null,
          threads: {},
          onThread: none,
          onMode: none,
          onOpen: none,
          onSend: none,
          onTell: none,
          onSavePost: none,
          onReal: none,
          onBack: none,
        }),
      ),
    );

  it("Ask me first: Send on what's not sent, the owner's line, the night one ready", () => {
    const said = day("ask");
    for (const words of [
      "PREVIEW",
      "Your Saturday with Waggle",
      "Made from what you showed me. Nothing was sent to anyone.",
      "You tapped Send",
      "Comment on your photo",
      "Plus a private message, on Facebook and Instagram",
      "|Send|",
      "|Looks good|",
      "|Change it|",
      "Waggle won't guess this one.",
      "|Tell Waggle|",
      "Written and ready when you wake up",
      "|Put Waggle on my messages|",
    ]) {
      expect(said).toContain(words);
    }
    expect(said).not.toContain("This comes with a plan");
  });

  it("Reply on its own: answered, with the plan said plainly; one to check first needs them", () => {
    const said = day("own");
    expect(said).toContain("This comes with a plan. On Free, you approve every reply.");
    expect(said).toContain("Waggle answered while you slept");
    expect(said).not.toContain("|Send|");
    const check = day("own", { lines: [line({ checkFirst: true })] });
    expect(check).toContain("Needs you");
    expect(check).not.toContain("From $45");
    expect(day("ask", { lines: [line({ checkFirst: true })] })).toContain("From $45");
  });

  it("Needs you: on its own the customer hears back at once; Ask me first sends nothing (17 Dec)", () => {
    const open = { lines: [line({ needsOwner: true, reply: null, question: "Gluten-free?" })] };
    expect(day("own", open)).toContain("We'll check and get back to you.");
    expect(day("ask", open)).not.toContain("We'll check and get back to you.");
  });

  it("4a: what's ready shows, the rest is on its way; after 45 seconds only what's ready", () => {
    const half = [
      line({}),
      line({ slot: "night", reply: null, state: "writing", question: "Late?" }),
    ];
    expect(day("ask", { lines: half })).toContain("Still writing the rest of your day…");
    const done = day("ask", { lines: half, timeUp: true });
    expect(done).not.toContain("Still writing");
    expect(done).not.toContain("Late?");
  });

  it("6: what they told Waggle, used at once", () => {
    const said = day("ask", {
      lines: [line({ needsOwner: true, reply: "Yes, $10 more.", told: "Yes, almond flour" })],
    });
    expect(said).toContain("Waggle knows this now");
    expect(said).toContain("|You told Waggle|Yes, almond flour|");
  });
});

describe("4 on a computer (board RDayDesktop)", () => {
  const lines = [
    line({}),
    line({ slot: "midday", channel: "comment", question: "how much??" }),
    line({ slot: "afternoon", channel: "post", reply: "Cakes from $45.", approved: true }),
    line({ slot: "evening", question: "Gluten-free?", reply: null, needsOwner: true }),
    line({ slot: "night", question: "How early?", reply: "3 days!" }),
  ];
  const desk = (over: { lines?: LineView[]; mode?: "ask" | "own" } = {}) =>
    renderToStaticMarkup(
      createElement(DayDesk, {
        head: null,
        lines: over.lines ?? lines,
        mode: over.mode ?? "ask",
        writing: false,
        hasPhoto: true,
        busy: null,
        error: null,
        scene: { ...scene, place: "shop" },
        threads: {},
        onThread: none,
        onSend: none,
        onTell: none,
        onSavePost: none,
        onReal: none,
        onBack: none,
      }),
    );
  const scene = {
    place: "shop" as const,
    name: "Sweet Bee Cakes",
    photos: [],
    board: true,
    note: false,
    at: "sign" as const,
    from: null,
  };
  it("the five moments, and only the open one with its button", () => {
    const html = desk();
    const said = text(html);
    for (const t of ["7:42 AM", "12:10 PM", "3:00 PM", "6:20 PM", "11:48 PM"]) {
      expect(said).toContain(t);
    }
    expect(said.match(/\|Send\|/g)).toHaveLength(1);
    expect(said).not.toContain("|Looks good|");
    expect(said).toContain("You tapped Looks good");
    expect(html).toContain('placeholder="Reply as your customer"');
    expect(html).toContain('data-hour="morning"');
  });
  it("the first moment is whatever the day starts with", () => {
    const said = text(desk({ lines: [lines[3]!] }));
    expect(said).toContain("Waggle won't guess this one.");
    expect(said).toContain("|Tell Waggle|");
  });
  it("the way on is honey only at the end, and not while something else is", () => {
    const way = (html: string) => /<button[^>]*>Put Waggle on my messages/.exec(html)![0];
    const honey = (html: string) => /bg-(honey|primary)/.test(way(html));
    const night = lines[4]!;
    expect(honey(desk())).toBe(false);
    expect(honey(desk({ mode: "own" }))).toBe(false);
    expect(honey(desk({ lines: [night] }))).toBe(true);
    expect(honey(desk({ lines: [lines[3]!], mode: "own" }))).toBe(false);
  });
  it("Reply on its own: answered, and the owner's one still isn't", () => {
    const said = text(desk({ mode: "own" }));
    expect(said).toContain("Waggle answered while you slept");
    expect(said).not.toContain("|Send|");
    expect(text(desk({ mode: "own", lines: [lines[3]!] }))).toContain("We'll check");
  });
  it("every place has its hours, the lamps on after dark", () => {
    for (const place of ["shop", "salon", "clinic", "gym", "van", "house", "desk"] as const) {
      for (const [slot, light] of [
        ["midday", "at-day"],
        ["night", "at-night"],
      ] as const) {
        const html = renderToStaticMarkup(
          createElement(DayScene, { slot, scene: { ...scene, place } }),
        );
        expect(html).toContain(light);
        // On the house's small yard sign the name takes two lines.
        expect(html).toContain(">Sweet");
      }
    }
  });
});

describe("2 · show, 3 · getting to know", () => {
  const thing = (over: Partial<ThingView>): ThingView => ({
    id: "t1",
    kind: "file",
    label: "old-menu.pdf",
    state: "read",
    items: 1,
    thumbs: [],
    old: false,
    ...over,
  });
  const show = (
    things: ThingView[],
    business: { name: string | null; kind: string | null } = { name: null, kind: null },
    ai: { open?: boolean; text?: string; copied?: boolean } = {},
  ) =>
    renderToStaticMarkup(
      createElement(ShowPart, {
        things,
        business,
        previews: {},
        error: null,
        adding: false,
        removing: null,
        canTalk: true,
        ai: {
          prompt: "PROMPT",
          max: 100,
          open: false,
          text: "",
          copied: false,
          busy: false,
          error: null,
          onOpen: none,
          onClose: none,
          onText: none,
          onCopied: none,
          onAdd: none,
          ...ai,
        },
        onAdd: async () => true,
        onPhotos: none,
        onFile: none,
        onFiles: none,
        onRemove: none,
        onGo: none,
      }),
    );
  it("2: Ask my AI on its own row, then the other ways to add, Say it only where the browser can", () => {
    // On the server, and where the browser has no speech recognition: the other three.
    const without = text(show([]));
    expect(without).toContain("Paste a link, or tell me what you do");
    expect(without).toContain(
      "|Ask my AI|ChatGPT, Claude or Grok knows you|or add|Photos|Price list, menu, or your work|A file|PDF, Word or Excel|",
    );
    expect(without).not.toMatch(/Say it|Show me my day/);
    speech.supported = true;
    expect(text(show([]))).toContain("|Say it|Just talk, Waggle listens|");
    // Always a row of its own, above the others, also when their AI has answered.
    for (const t of [thing({ kind: "link" }), thing({ kind: "ai", label: "My AI's answer" })]) {
      expect(text(show([t]))).toContain(
        "|Ask my AI|ChatGPT, Claude or Grok knows you|or add|Photos|A file|Say it|",
      );
    }
    speech.listening = true;
    expect(text(show([]))).toContain("Listening… tap to stop");
    Object.assign(speech, { supported: false, listening: false });
  });
  it("a quiet street, then the place that fits, with its name and their photos (board 2)", () => {
    expect(show([])).toContain('data-place="street"');
    expect(show([thing({ state: "reading" })])).toContain('data-place="street"');
    const van = show(
      [thing({ kind: "link" }), thing({ id: "t2", kind: "photos", thumbs: ["https://x/1"] })],
      { name: "Bright Plumbing", kind: "services" },
    );
    expect(van).toContain('data-place="van"');
    expect(van).toContain("Bright Plumbing");
    expect(van).toContain('href="https://x/1"');
    for (const kind of ["food", "beauty", "health", "fitness", "realestate", "online", null]) {
      expect(show([thing({})], { name: "Us", kind })).toContain(">Us</tspan>");
    }
  });
  it("2b: opened, the prompt, the paste box and Add, on the same page", () => {
    const html = show([], undefined, { open: true });
    expect(text(html)).toContain(
      "|1 · Copy this into any AI|Tell me about my business: what I sell, prices, hours, how I write to customers…|Copy prompt|2 · Paste your AI's answer here|Add|",
    );
    expect(text(html)).toContain("Show Waggle your business");
    expect(text(html)).not.toContain("Show me my day");
  });
  it("Show me my day waits until one thing is read", () => {
    const button = (html: string) => /<button[^>]*>Show me my day/.exec(html)![0];
    expect(button(show([thing({ state: "reading" })]))).toContain("disabled");
    expect(button(show([thing({})]))).not.toContain('disabled=""');
  });

  const learn = (
    snap: Partial<DaySnapshot>,
    over: { revealed?: number; open?: boolean; written?: boolean } = {},
  ) =>
    text(
      renderToStaticMarkup(
        createElement(LearnPart, {
          snap: { ...EMPTY_SNAPSHOT, ...snap },
          revealed: 9,
          reading: false,
          error: null,
          busy: false,
          editing: null,
          written: false,
          open: false,
          ...over,
          onOpen: none,
          onGo: none,
          onEdit: none,
          onFix: none,
          onPick: none,
          onPhotos: none,
          onFile: none,
          onAi: none,
          onBack: none,
        }),
      ),
    );
  it("stays on one screen: 4 rows, then how many more; opened, all of them and the way on", () => {
    const findings = Array.from({ length: 35 }, (_, i) => ({
      ref: `f${i}`,
      strong: `Thing ${i}.`,
      rest: "",
      value: "x",
    }));
    const said = learn({ things: [thing({})], findings });
    expect(said).toContain("Thing 3.");
    expect(said).not.toContain("Thing 4.");
    expect(said).toContain("and 31 more");
    expect(said).toContain("Writing your next post");
    // Not yet: the rows come one by one.
    expect(learn({ things: [thing({})], findings }, { revealed: 2 })).not.toMatch(/Thing 2|more/);
    const open = learn({ things: [thing({})], findings }, { open: true, written: true });
    expect(open).toContain("Thing 34.");
    expect(open).toContain("|Show me my day|");
    expect(open).not.toContain("31 more");
  });
  it("3b: names what it couldn't read, and only says the rest is fine when there is a rest", () => {
    const failed = thing({ id: "t2", state: "failed" });
    const said = learn({ things: [thing({ label: "a.pdf" }), failed], name: "Sweet Bee Cakes" });
    expect(said).toContain("Getting to know Sweet Bee Cakes");
    expect(said).toContain("I couldn't read old-menu.pdf.| The rest is fine.|");
    expect(said).toContain("|Try another file|");
    expect(learn({ things: [failed] })).not.toContain("The rest is fine");
  });
  it("an old .doc is named, with what to do about it", () => {
    const said = learn({
      things: [thing({}), thing({ id: "t2", label: "old-menu.doc", state: "failed", old: true })],
    });
    expect(said).toContain("I couldn't read old-menu.doc.| The rest is fine. Save it as a PDF,");
  });
  it("3c: asks, with each one's source, and isn't writing meanwhile", () => {
    const said = learn({
      things: [thing({})],
      conflicts: [
        {
          key: "price:cake",
          kind: "price",
          about: "For a birthday cake",
          options: [{ factId: "a", label: "$45, from your price list" }],
        },
      ],
    });
    expect(said).toContain("|Which price is right?|For a birthday cake|$45, from your price list|");
    expect(said).not.toContain("Writing your next post");
  });
});

describe("8 · after connecting", () => {
  it("the approved post waits; without one there's no card", () => {
    const html = renderToStaticMarkup(
      createElement(DayPostCard, { post: { text: "Cakes from $45.", photo: null, things: 6 } }),
    );
    expect(text(html)).toContain(
      "|Your post is ready|Cakes from $45.|See my post|Waggle also remembers the 6 things you showed it|",
    );
    expect(html).toContain("/setup/first-post?day=1");
    expect(renderToStaticMarkup(createElement(DayPostCard, { post: null }))).toBe("");
  });
});
