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
const { AiPart } = await import("./ai-part");
const { DayPart } = await import("./day-part");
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
      "|Make this real|",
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
        onAi: none,
        onAdd: async () => true,
        onPhotos: none,
        onFile: none,
        onFiles: none,
        onRemove: none,
        onGo: none,
      }),
    );
  it("2: the board's four ways to add, Say it only where the browser can", () => {
    // On the server, and where the browser has no speech recognition: the other three.
    const without = text(show([]));
    expect(without).toContain("Paste a link, or tell me what you do");
    expect(without).toContain(
      "|Photos|Price list, menu, or your work|A file|PDF, Word or Excel|Ask my AI|ChatGPT, Claude or Grok knows you|",
    );
    expect(without).not.toMatch(/Say it|Show me my day/);
    speech.supported = true;
    expect(text(show([]))).toContain("|Say it|Just talk, Waggle listens|");
    expect(text(show([thing({})]))).toContain("|Photos|A file|Say it|Ask my AI|");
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
  it("2b: the prompt, the paste box and Show me my day", () => {
    const said = text(
      renderToStaticMarkup(
        createElement(AiPart, {
          prompt: "PROMPT",
          max: 100,
          busy: false,
          error: null,
          onAdd: none,
          onBack: none,
        }),
      ),
    );
    expect(said).toContain(
      "|Ask my AI|1 · Copy this into any AI|Tell me about my business: what I sell, prices, hours, how I write to customers…|Copy prompt|2 · Paste your AI's answer here|Show me my day|",
    );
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
