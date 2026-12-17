import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_SNAPSHOT, OLD_OFFICE_TYPE, WORD_TYPE, type DaySnapshot, type LineView } from "./day";

vi.mock("server-only", () => ({}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
const later: (() => Promise<void>)[] = [];
vi.mock("next/server", () => ({ after: (f: () => Promise<void>) => later.push(f) }));
const makeBrandForTry = vi.fn(async () => {});
vi.mock("../actions", () => ({ makeBrandForTry }));
const tenant = { id: "t1", userId: "u1", organizationId: "o1", name: "My business", role: "owner" };
const getTenantFor = vi.fn(async (): Promise<typeof tenant | null> => tenant);
const openBrandOrgId = vi.fn(async (): Promise<string | null> => "o1");
vi.mock("@/features/tenants", () => ({ getTenantFor, openBrandOrgId }));
const saveAnswer = vi.fn(async () => ({ ok: true, id: "k9" }));
vi.mock("@/features/knowledge-base", () => ({ saveAnswer }));
vi.mock("@/features/ai-setup", () => ({ PASTE_MAX: 30_000 }));
vi.mock("@/features/publishing", () => ({ POST_TEXT_MAX: 2200 }));
const writeAudit = vi.fn();
vi.mock("@/lib/audit", () => ({ writeAudit }));
const send = vi.fn(async () => ({ providerId: null, mode: "logged" }));
vi.mock("@/lib/email/mailer", () => ({ getMailer: () => ({ send }) }));
vi.mock("@/lib/facts", () => ({ markFactChecked: vi.fn() }));
const recordJourney = vi.fn();
vi.mock("@/lib/journey", () => ({ recordJourney }));
vi.mock("@/lib/supabase/server", () => ({
  getCurrentUser: async () => ({ id: "u1", email: "owner@test.local" }),
}));
const rows: { op: string; table: string; values?: unknown }[] = [];
let updated: unknown[] = [{ id: "x" }];
vi.mock("@/lib/supabase/service", () => ({
  getServiceClient: () => ({
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "neq", "is", "not", "gte"]) chain[m] = () => chain;
      for (const op of ["insert", "update", "delete"]) {
        chain[op] = (values?: unknown) => {
          rows.push({ op, table, values });
          return chain;
        };
      }
      chain.single = async () => ({ data: { id: "thing1" }, error: null });
      chain.maybeSingle = async () => ({ data: null });
      chain.then = (r: (v: unknown) => unknown) => r({ data: updated, error: null });
      return chain;
    },
  }),
}));
vi.mock("../try-first-store", () => ({ flagHeavyUse: vi.fn() }));
vi.mock("./files", () => ({
  deleteFiles: vi.fn(),
  newPath: (t: string, type: string) => `${t}/${type}`,
  signUploads: async (_: unknown, paths: string[]) =>
    paths.map((path) => ({ path, token: "one-time" })),
}));
const readThing = vi.fn(async () => {});
vi.mock("./read-run", () => ({ readThing }));
const countSteps = vi.fn(async () => 0);
const loadThings = vi.fn(async (): Promise<unknown[]> => []);
const loadSnapshot = vi.fn(async (): Promise<DaySnapshot> => EMPTY_SNAPSHOT);
const loadLine = vi.fn(async (): Promise<unknown> => null);
const dayLlm = vi.fn(async (): Promise<unknown> => ({}));
vi.mock("./store", () => ({
  countSteps,
  dayLlm,
  loadDayFacts: vi.fn(async () => []),
  loadLine,
  loadSnapshot,
  loadThings,
  markStale: vi.fn(),
}));
const planNewDay = vi.fn(async (): Promise<unknown> => ({ ok: true }));
const answerFrom = vi.fn(async (): Promise<unknown> => ({ reply: null, needsOwner: true }));
vi.mock("./write-run", () => ({ answerFrom, claimLine: vi.fn(), planNewDay, writeLine: vi.fn() }));

const a = await import("./actions");

const ID = "0d6f2c1a-3b4e-4f5a-9b8c-7d6e5f4a3b2c";
const line = (over: Partial<LineView>): LineView => ({
  id: ID,
  slot: "morning",
  channel: "message",
  question: "Do you do <b>cakes</b>?",
  reply: "Yes!",
  state: "ready",
  needsOwner: false,
  checkFirst: false,
  told: null,
  sent: false,
  approved: false,
  photo: null,
  ...over,
});
const snap = (over: Partial<DaySnapshot> = {}): DaySnapshot => ({
  ...EMPTY_SNAPSHOT,
  things: [
    { id: ID, kind: "words", label: "Cakes", state: "read", items: 1, thumbs: [], old: false },
  ],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  rows.length = 0;
  later.length = 0;
  updated = [{ id: "x" }];
  getTenantFor.mockResolvedValue(tenant);
  countSteps.mockResolvedValue(0);
  loadThings.mockResolvedValue([]);
  loadSnapshot.mockResolvedValue(EMPTY_SNAPSHOT);
});

describe("Add: a link or a few words", () => {
  it("a link is read from its full address, shown short; the answer doesn't wait for it", async () => {
    expect(await a.addTyped(" www.sweetbeecakes.com/ ")).toEqual({ ok: true, id: "thing1" });
    expect(rows[0]).toMatchObject({
      op: "insert",
      table: "day_things",
      values: { kind: "link", label: "sweetbeecakes.com", state: "reading", tenant_id: "t1" },
    });
    expect(readThing).not.toHaveBeenCalled();
    await later[0]!();
    expect(readThing).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ kind: "link", source: "https://www.sweetbeecakes.com/" }),
    );
  });

  it("words stay words, even with a dot or an email in them", async () => {
    for (const words of ["No wedding cakes, sorry!", "Email me@bee.com to order"]) {
      await a.addTyped(words);
      expect(rows.at(-1)!.values).toMatchObject({ kind: "words", label: words });
    }
  });

  it("inside addresses, other ports, logins and social pages are refused before anything happens", async () => {
    for (const bad of [
      "http://127.0.0.1/admin",
      "http://169.254.169.254/latest/meta-data",
      "https://shop.internal",
      "https://bee.com:8080/",
      "https://me:pw@bee.com/",
      "instagram.com/sweetbee",
    ]) {
      expect(await a.addTyped(bad)).toEqual({ ok: false, reason: "link" });
    }
    expect(makeBrandForTry).not.toHaveBeenCalled();
    expect(rows).toEqual([]);
  });

  it("one word or nothing asks for more, with no business made", async () => {
    expect(await a.addTyped("cakes")).toEqual({ ok: false, reason: "thin" });
    expect(await a.addTyped("  ")).toEqual({ ok: false, reason: "thin" });
    expect(await a.addTyped(7)).toEqual({ ok: false, reason: "failed" });
    expect(makeBrandForTry).not.toHaveBeenCalled();
  });

  it("10 things at most, and a daily limit that × can't undo", async () => {
    loadThings.mockResolvedValue([{ items: 8 }, { items: 2 }]);
    expect(await a.addTyped("Pickup only please")).toEqual({ ok: false, reason: "full" });
    loadThings.mockResolvedValue([]);
    countSteps.mockResolvedValue(30);
    expect(await a.addTyped("Pickup only please")).toEqual({ ok: false, reason: "limit" });
    expect(rows).toEqual([]);
  });

  it("never the owner's words in the audit or the journey (rule 10)", async () => {
    await a.addTyped("Secret recipe cakes");
    const said = JSON.stringify([writeAudit.mock.calls, recordJourney.mock.calls]);
    expect(said).toContain("day_thing_added");
    expect(said).not.toContain("Secret");
    expect(writeAudit.mock.calls[0]![1].details).toEqual({
      dayThingId: "thing1",
      kind: "words",
      items: 1,
    });
  });
});

describe("nothing readable added yet (QA, 17 Dec)", () => {
  it("a bad first link leaves no business; how it's going is null, never the lookup that redirects", async () => {
    openBrandOrgId.mockResolvedValueOnce(null);
    getTenantFor.mockClear();
    expect(await a.loadDay()).toBeNull();
    expect(getTenantFor).not.toHaveBeenCalled();
  });
});

describe("Photos and A file", () => {
  it("a one-time link for each, whatever the size up to 10 MB; read only once uploaded", async () => {
    const photo = { name: "a.jpg", type: "image/jpeg", size: 6 * 1024 * 1024 };
    const r = await a.addFiles({ kind: "photos", files: [photo, photo, photo] });
    expect(r).toMatchObject({ ok: true, uploads: [{ token: "one-time" }, {}, {}] });
    expect(rows[0]!.values).toMatchObject({ label: "3 photos", items: 3, state: "uploading" });
    expect(later).toHaveLength(0);
  });

  it("too big, the wrong type, or two files at once: refused first", async () => {
    const pdf = { name: "p.pdf", type: "application/pdf", size: 100 };
    expect(await a.addFiles({ kind: "file", files: [{ ...pdf, size: 11 * 1024 * 1024 }] })).toEqual(
      {
        ok: false,
        reason: "size",
      },
    );
    expect(
      await a.addFiles({ kind: "file", files: [{ ...pdf, type: "application/x-msdownload" }] }),
    ).toEqual({ ok: false, reason: "type" });
    expect(await a.addFiles({ kind: "file", files: [pdf, pdf] })).toEqual({
      ok: false,
      reason: "type",
    });
    expect(makeBrandForTry).not.toHaveBeenCalled();
  });
});

describe("Word, Excel and my AI's answer (part 2)", () => {
  it("a .docx gets its link like a PDF does; an old .doc is never uploaded and says so", async () => {
    const docx = { name: "menu.docx", type: WORD_TYPE, size: 100 };
    expect(await a.addFiles({ kind: "file", files: [docx] })).toMatchObject({
      ok: true,
      uploads: [{ token: "one-time" }],
    });
    const old = { name: "old-menu.doc", type: OLD_OFFICE_TYPE, size: 100 };
    expect(await a.addFiles({ kind: "file", files: [old] })).toMatchObject({
      ok: true,
      uploads: [],
    });
    expect(rows.filter((r) => r.op === "insert").at(-1)!.values).toMatchObject({
      label: "old-menu.doc",
      state: "failed",
      paths: [],
      found: { why: "old" },
    });
    expect(later).toHaveLength(0);
  });

  it("the pasted answer is one thing, read after the tap, its words never in the list's name", async () => {
    expect(await a.addAiAnswer("BUSINESS\nName: Sweet Bee")).toEqual({ ok: true, id: "thing1" });
    expect(rows[0]!.values).toMatchObject({ kind: "ai", label: "My AI's answer" });
    await later[0]!();
    expect(readThing).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ kind: "ai", source: "BUSINESS\nName: Sweet Bee" }),
    );
    expect(await a.addAiAnswer(" ")).toEqual({ ok: false, reason: "thin" });
    expect(await a.addAiAnswer("x ".repeat(20_000))).toEqual({ ok: false, reason: "failed" });
  });

  it("long words are read whole; the list keeps their start", async () => {
    const long = "We bake cakes. ".repeat(100).trim();
    await a.addTyped(long);
    expect((rows[0]!.values as { label: string }).label).toHaveLength(600);
    await later[0]!();
    expect(readThing).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ source: long }),
    );
  });
});

describe("Show me my day", () => {
  it("waits for reading, and never starts while two things disagree", async () => {
    loadSnapshot.mockResolvedValue(snap({ things: [{ ...snap().things[0]!, state: "reading" }] }));
    expect(await a.startDay({ weekday: 6 })).toEqual({ ok: false, reason: "reading" });
    loadSnapshot.mockResolvedValue(
      snap({ conflicts: [{ key: "hours", kind: "hours", about: null, options: [] }] }),
    );
    expect(await a.startDay({ weekday: 6 })).toEqual({ ok: false, reason: "conflict" });
    expect(planNewDay).not.toHaveBeenCalled();
  });

  it("nothing changed: the same day again, with no AI", async () => {
    const same = snap({ day: { weekday: 6, stale: false, lines: [line({})] } });
    loadSnapshot.mockResolvedValue(same);
    expect(await a.startDay({ weekday: 0 })).toEqual({ ok: true, day: same });
    expect(planNewDay).not.toHaveBeenCalled();
  });

  it("something changed: a new one, 10 a day at most", async () => {
    loadSnapshot.mockResolvedValue(snap({ day: { weekday: 6, stale: true, lines: [line({})] } }));
    expect(await a.startDay({ weekday: 0 })).toMatchObject({ ok: true });
    expect(planNewDay).toHaveBeenCalledTimes(1);
    countSteps.mockResolvedValue(10);
    expect(await a.startDay({ weekday: 0 })).toEqual({ ok: false, reason: "limit" });
    expect(planNewDay).toHaveBeenCalledTimes(1);
  });

  it("this month's AI used up: the usual failure", async () => {
    loadSnapshot.mockResolvedValue(snap());
    dayLlm.mockResolvedValueOnce(null);
    expect(await a.startDay({ weekday: 0 })).toEqual({ ok: false, reason: "failed" });
    expect(planNewDay).not.toHaveBeenCalled();
  });
});

describe("the day's taps", () => {
  it("Send only changes the preview: no email, no message, one audit row", async () => {
    expect(await a.sendLine(ID)).toEqual({ ok: true });
    expect(rows).toEqual([
      { op: "update", table: "day_lines", values: { sent_at: expect.any(String) } },
    ]);
    expect(send).not.toHaveBeenCalled();
  });

  it("Tell Waggle: saved as the owner's fact; when the AI can't write it, their words are the reply", async () => {
    loadLine.mockResolvedValue({
      id: ID,
      needs_owner: true,
      question: "Gluten-free?",
      kb_entry_id: null,
    });
    expect(await a.teachLine({ id: ID, answer: "Yes, almond flour, $10 more" })).toEqual({
      ok: true,
    });
    expect(saveAnswer).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ question: "Gluten-free?", answer: "Yes, almond flour, $10 more" }),
    );
    expect(rows.at(-1)!.values).toMatchObject({
      reply: "Yes, almond flour, $10 more",
      kb_entry_id: "k9",
    });
  });

  it("Tell Waggle works only on a line that needs the owner", async () => {
    loadLine.mockResolvedValue({ id: ID, needs_owner: false, question: "x" });
    expect(await a.teachLine({ id: ID, answer: "y" })).toEqual({ ok: false });
    expect(saveAnswer).not.toHaveBeenCalled();
  });

  it("be the customer: 3 questions at most; what isn't known goes to the owner", async () => {
    const turns = (n: number) =>
      Array.from({ length: n }, () => [
        { from: "customer", text: "q" },
        { from: "business", text: "r" },
      ]).flat();
    expect(await a.askInDay({ question: "Saturday?", history: turns(1) })).toEqual({
      ok: true,
      reply: "Good question! We'll check and get back to you.",
    });
    expect(await a.askInDay({ question: "x", history: turns(3) })).toMatchObject({ ok: false });
    expect(answerFrom).toHaveBeenCalledTimes(1);
  });

  it("the place they tapped is counted, only a real one", async () => {
    await a.dayConnectTapped("instagram");
    await a.dayConnectTapped("<script>");
    expect(recordJourney).toHaveBeenCalledTimes(1);
    expect(recordJourney.mock.calls[0]![1]).toMatchObject({
      step: "day_connect_tapped",
      details: { platform: "instagram" },
    });
  });

  it("somebody whose role can't change the business changes nothing", async () => {
    getTenantFor.mockResolvedValue(null);
    expect(await a.loadDay()).toBeNull();
    expect(await a.removeThing(ID)).toEqual({ ok: false });
    expect(await a.fixFinding({ ref: ID, value: "x" })).toEqual({ ok: false });
    expect(await a.savePost({ id: ID, approve: true })).toEqual({ ok: false });
    expect(rows).toEqual([]);
  });
});

describe("Email me my day", () => {
  const withDay = snap({
    day: {
      weekday: 6,
      stale: false,
      lines: [line({}), line({ slot: "evening", reply: null, needsOwner: true })],
    },
  });
  it("to their own login address, what's on the screen, safely written", async () => {
    loadSnapshot.mockResolvedValue(withDay);
    expect(await a.emailDay()).toEqual({ ok: true, email: "owner@test.local" });
    const mail = (
      send.mock.calls as unknown as [
        { to: string[]; subject: string; html: string; text: string },
      ][]
    )[0]![0];
    expect(mail.to).toEqual(["owner@test.local"]);
    expect(mail.subject).toBe("Your Saturday with Waggle");
    expect(mail.html).toContain("Do you do &lt;b&gt;cakes&lt;/b&gt;?");
    expect(mail.text).toContain("7:42 AM · Message from Ana");
    expect(mail.text).toContain("Waggle won't guess this one.");
    expect(mail.text).toContain("/login?next=%2Fconnect%2Ftry");
  });
  it("3 an hour, and never an empty day", async () => {
    expect(await a.emailDay()).toEqual({ ok: false, reason: "failed" });
    loadSnapshot.mockResolvedValue(withDay);
    countSteps.mockResolvedValue(3);
    expect(await a.emailDay()).toEqual({ ok: false, reason: "limit" });
    expect(send).not.toHaveBeenCalled();
  });
});
