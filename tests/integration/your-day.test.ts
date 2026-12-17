import { randomUUID } from "node:crypto";
import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { GenerateObjectInput, LlmClient } from "@/lib/llm/client";
import { mockEmbedding } from "@/lib/llm/mock";
import { mockFetchDeps } from "@/lib/web-read/mock";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

vi.mock("server-only", () => ({}));
const { DAY_FILES_BUCKET, deleteTenantFiles, newPath, readFile, signUploads } =
  await import("@/features/setup/day/files");
const { readThing, sweepDayFiles } = await import("@/features/setup/day/read-run");
const { loadApprovedPost, loadSnapshot } = await import("@/features/setup/day/store");
const { claimLine, planNewDay, writeLine } = await import("@/features/setup/day/write-run");

// Your day with Waggle (approved 17 Dec) on the real local database and storage, with a fake AI
// (rule 14): files are read then deleted, × takes exactly its own facts, the day is kept, and what
// the facts don't cover goes to the owner.

const db = serviceClient();
let tenantId: string;
let userId: string;
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
const PDF = new TextEncoder().encode("%PDF-1.4 fake");

/** Answers each call by what it's for, like the real prompts would. */
function fakeLlm(
  over: { photo?: "list" | "work"; reply?: string; post?: string; fail?: boolean } = {},
): LlmClient {
  return {
    async generateObject<T>(input: GenerateObjectInput<T>) {
      if (over.fail) throw new Error("AI down");
      const object = (() => {
        if (input.image) {
          return over.photo === "list"
            ? { about: "list", lines: ["Cake: $45", "Pickup only"] }
            : { about: "work", lines: [] };
        }
        if (input.purpose === "draft") {
          return {
            reply: over.reply ?? "Cakes are $45!",
            needsHuman: false,
            reason: null,
            lead: null,
          };
        }
        if (input.system.includes("one social media post")) {
          return { post: over.post ?? "Cakes for $45. Pickup only." };
        }
        return input.mock!();
      })();
      return { object: input.schema.parse(object), model: "fake" };
    },
    async runTools() {
      throw new Error("not used");
    },
    async embed(input) {
      return { embedding: mockEmbedding(input.value), model: "fake" };
    },
  };
}

const deps = (llm: LlmClient | null = fakeLlm()) => ({ db, llm, fetch: mockFetchDeps() });

async function addThing(
  kind: "link" | "words" | "photos" | "file" | "ai",
  label: string,
  paths: string[] = [],
) {
  const { data, error } = await db
    .from("day_things")
    .insert({ tenant_id: tenantId, kind, label, state: "reading", paths, items: paths.length || 1 })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}
const read = (
  id: string,
  kind: "link" | "words" | "photos" | "file" | "ai",
  source: string | null,
  paths: string[] = [],
  llm: LlmClient | null = fakeLlm(),
) => readThing(deps(llm), { id, tenantId, actor: userId, kind, source, paths });

/** The way a browser does it: a one-time link, no login on storage. */
async function upload(type: string, bytes: Uint8Array) {
  const path = newPath(tenantId, type);
  const [link] = await signUploads(db, [path]);
  const { error } = await anonClient()
    .storage.from(DAY_FILES_BUCKET)
    .uploadToSignedUrl(link!.path, link!.token, new Blob([bytes as BlobPart], { type }), {
      contentType: type,
    });
  return { path, error };
}
const filesLeft = async () =>
  ((await db.storage.from(DAY_FILES_BUCKET).list(tenantId)).data ?? []).map(
    (f) => `${tenantId}/${f.name}`,
  );
const factsOf = async (thingId: string) =>
  (
    (await db.from("kb_entries").select("title, content, needs_check").eq("day_thing_id", thingId))
      .data ?? []
  ).map((f) => `${f.title}|${f.content}|${f.needs_check}`);

beforeAll(async () => {
  const { data: user } = await db.auth.admin.createUser({
    email: uniqueEmail(),
    email_confirm: true,
  });
  userId = user.user!.id;
  const { data } = await db
    .from("tenants")
    .insert({ name: `Day ${randomUUID().slice(0, 6)}` })
    .select("id")
    .single();
  tenantId = data!.id;
});
afterAll(async () => {
  await deleteTenantFiles(db, tenantId);
  await db.from("tenants").delete().eq("id", tenantId);
  await db.auth.admin.deleteUser(userId);
});

describe("reading what the owner shows", () => {
  it("a price list photo is read, then deleted; a photo of their work stays", async () => {
    const list = await upload("image/png", PNG);
    expect(list.error).toBeNull();
    const a = await addThing("photos", "1 photo", [list.path]);
    await read(a, "photos", null, [list.path], fakeLlm({ photo: "list" }));
    expect(await filesLeft()).toEqual([]);
    expect(await factsOf(a)).toEqual([
      "Prices|Cake: $45|true",
      "What you told me|Pickup only|true",
    ]);

    const work = await upload("image/png", PNG);
    const b = await addThing("photos", "1 photo", [work.path]);
    await read(b, "photos", null, [work.path]);
    expect(await filesLeft()).toEqual([work.path]);
    const snap = await loadSnapshot(db, tenantId);
    const t = snap.things.find((x) => x.id === b)!;
    expect(t.state).toBe("read");
    expect(t.thumbs[0]).toContain("/storage/v1/object/sign/day-files/");
    await db.from("day_things").delete().in("id", [a, b]);
    await deleteTenantFiles(db, tenantId);
  });

  it("a PDF is read and deleted; something else in a .pdf can't be read, and goes too", async () => {
    const good = await upload("application/pdf", PDF);
    const a = await addThing("file", "price-list.pdf", [good.path]);
    await read(a, "file", null, [good.path]);
    const fake = await upload("application/pdf", new TextEncoder().encode("<html>"));
    const b = await addThing("file", "old-menu.pdf", [fake.path]);
    await read(b, "file", null, [fake.path]);
    const { things } = await loadSnapshot(db, tenantId);
    expect(things.map((t) => [t.label, t.state])).toEqual([
      ["price-list.pdf", "read"],
      ["old-menu.pdf", "failed"],
    ]);
    expect(await filesLeft()).toEqual([]);
    await db.from("day_things").delete().in("id", [a, b]);
  });

  it("the bucket refuses other types, and nobody reads it without the server", async () => {
    expect((await upload("text/html", PNG)).error).not.toBeNull();
    const { path } = await upload("image/png", PNG);
    const { data } = await anonClient().storage.from(DAY_FILES_BUCKET).download(path);
    expect(data).toBeNull();
    expect((await readFile(db, path))?.type).toBe("image/png");
    await deleteTenantFiles(db, tenantId);
    expect(await filesLeft()).toEqual([]);
  });

  it("the AI failing (or used up) deletes the file anyway and says it couldn't be read", async () => {
    for (const llm of [fakeLlm({ fail: true }), null]) {
      const { path } = await upload("application/pdf", PDF);
      const id = await addThing("file", "x.pdf", [path]);
      await read(id, "file", null, [path], llm);
      expect((await loadSnapshot(db, tenantId)).things[0]!.state).toBe("failed");
      expect(await filesLeft()).toEqual([]);
      await db.from("day_things").delete().eq("id", id);
    }
  });

  it("× while it's being read: nothing of it stays", async () => {
    const { path } = await upload("image/png", PNG);
    const id = await addThing("photos", "1 photo", [path]);
    await db.from("day_things").delete().eq("id", id);
    await read(id, "photos", null, [path]);
    expect(await filesLeft()).toEqual([]);
    expect(await factsOf(id)).toEqual([]);
  });

  it("a page closed half-way: the sweep deletes the files, and leaves fresh ones alone", async () => {
    const { path } = await upload("application/pdf", PDF);
    const id = await addThing("file", "left.pdf", [path]);
    await sweepDayFiles(db, { tenantId });
    expect(await filesLeft()).toEqual([path]);
    await sweepDayFiles(db, { tenantId, now: new Date(Date.now() + 60 * 60_000) });
    expect(await filesLeft()).toEqual([]);
    const { things } = await loadSnapshot(db, tenantId);
    expect(things.find((t) => t.id === id)?.state).toBe("failed");
    await db.from("day_things").delete().eq("id", id);
  });
});

describe("part 2: Word, Excel, CSV and their own AI", () => {
  const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const docx = zipSync({
    "word/document.xml": strToU8(
      `<w:document><w:p><w:r><w:t>Cake: $45</w:t></w:r></w:p><w:p><w:r><w:t>Pickup only</w:t></w:r></w:p></w:document>`,
    ),
  });
  it("a .docx and a .csv are read without the AI copying them, then deleted", async () => {
    const word = await upload(WORD, docx);
    const csv = await upload("text/csv", strToU8("Pickup only"));
    expect([word.error, csv.error]).toEqual([null, null]);
    const a = await addThing("file", "menu.docx", [word.path]);
    await read(a, "file", null, [word.path]);
    const b = await addThing("file", "menu.csv", [csv.path]);
    await read(b, "file", null, [csv.path]);
    expect(await factsOf(a)).toEqual([
      "Prices|Cake: $45|true",
      "What you told me|Pickup only|true",
    ]);
    expect(await factsOf(b)).toEqual(["What you told me|Pickup only|true"]);
    expect(await filesLeft()).toEqual([]);
    await db.from("day_things").delete().in("id", [a, b]);
  });
  it("an old .doc renamed .docx (or one with a password) says what to do, and goes", async () => {
    const old = await upload(WORD, new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1]));
    const id = await addThing("file", "menu.docx", [old.path]);
    await read(id, "file", null, [old.path]);
    expect((await loadSnapshot(db, tenantId)).things[0]).toMatchObject({
      state: "failed",
      old: true,
    });
    expect(await filesLeft()).toEqual([]);
    await db.from("day_things").delete().eq("id", id);
  });
  it("their AI's answer: its facts wait to be checked, and × takes them", async () => {
    const id = await addThing("ai", "My AI's answer");
    const answer = "BUSINESS\nName: Sweet Bee\nHours: Mon-Fri 9am-5pm\nWHAT WE OFFER\n- Cake | $45";
    await read(id, "ai", answer);
    expect(await factsOf(id)).toEqual([
      "Prices|Cake: $45|true",
      "Opening hours|Mon-Fri 9am-5pm|true",
    ]);
    expect((await loadSnapshot(db, tenantId)).name).toBe("Sweet Bee");
    await db.from("day_things").delete().eq("id", id);
    expect(await factsOf(id)).toEqual([]);
  });
});

describe("websites", () => {
  const page = (body: string) => ({
    "https://slow.example.com/": { body: `<html><body>${body}</body></html>` },
  });
  it("a slow one is tried once more, and how they write is kept with it", async () => {
    const pages = mockFetchDeps({ pages: page("<p>Cake: $45</p><p>Pickup only</p>") });
    let calls = 0;
    const slow = {
      ...pages,
      resolve: async (host: string) => {
        calls += 1;
        if (calls <= 2) throw new Error("timed out");
        return pages.resolve(host);
      },
    };
    const id = await addThing("link", "slow.example.com");
    await readThing(
      { db, llm: fakeLlm(), fetch: slow },
      { id, tenantId, actor: userId, kind: "link", source: "https://slow.example.com/", paths: [] },
    );
    const snap = await loadSnapshot(db, tenantId);
    expect(snap.things[0]!.state).toBe("read");
    expect(snap.findings.at(-1)).toMatchObject({ ref: "tone", rest: " warm and short" });
    await db.from("day_things").delete().eq("id", id);
  });
  it("one with almost no text couldn't be read (3b), never an empty day", async () => {
    const id = await addThing("link", "slow.example.com");
    await readThing(
      { db, llm: fakeLlm(), fetch: mockFetchDeps({ pages: page("") }) },
      { id, tenantId, actor: userId, kind: "link", source: "https://slow.example.com/", paths: [] },
    );
    expect((await loadSnapshot(db, tenantId)).things[0]!.state).toBe("failed");
    expect(await planNewDay({ db, llm: fakeLlm() }, { tenantId, userId }, 1)).toEqual({
      ok: false,
      reason: "thin",
    });
    await db.from("day_things").delete().eq("id", id);
  });
});

describe("the day", () => {
  it("× takes exactly its own facts; the website stays", async () => {
    const site = await addThing("link", "sunny.example.com");
    await read(site, "link", "https://sunny.example.com/");
    const words = await addThing("words", "Cake: $45");
    await read(words, "words", "Cake: $45");
    expect((await factsOf(site)).length).toBeGreaterThan(0);
    expect(await factsOf(words)).toEqual(["Prices|Cake: $45|true"]);
    await db.from("day_things").delete().eq("id", site);
    expect(await factsOf(site)).toEqual([]);
    expect(await factsOf(words)).toEqual(["Prices|Cake: $45|true"]);
  });

  it("each line is written by itself; what isn't in the facts goes to the owner", async () => {
    const who = { tenantId, userId };
    expect(await planNewDay({ db, llm: fakeLlm() }, who, 6)).toEqual({ ok: true });
    let day = (await loadSnapshot(db, tenantId)).day!;
    expect(day.weekday).toBe(6);
    expect(day.lines.map((l) => [l.slot, l.state])).toEqual([
      ["morning", "waiting"],
      ["midday", "waiting"],
      ["afternoon", "waiting"],
      ["evening", "ready"],
      ["night", "waiting"],
    ]);
    const write = async (slot: string, llm: LlmClient) => {
      const line = await claimLine(db, tenantId, day.lines.find((l) => l.slot === slot)!.id);
      if (line) await writeLine({ db, llm }, who, line);
      return !!line;
    };
    await write("morning", fakeLlm());
    await write("midday", fakeLlm({ reply: "Only $30 today!" }));
    // A post with a price nobody gave is refused, then tried once more.
    await write("afternoon", fakeLlm({ post: "Cakes for $9 today!" }));
    expect(
      (await loadSnapshot(db, tenantId)).day!.lines.find((l) => l.slot === "afternoon"),
    ).toMatchObject({ state: "waiting", reply: null });
    await write("afternoon", fakeLlm());
    await write("night", fakeLlm({ fail: true }));
    day = (await loadSnapshot(db, tenantId)).day!;
    const at = (slot: string) => day.lines.find((l) => l.slot === slot)!;
    expect(at("morning")).toMatchObject({
      state: "ready",
      reply: "Cakes are $45!",
      needsOwner: false,
    });
    // A price nobody gave: never shown, the owner answers (rule 8).
    expect(at("midday")).toMatchObject({ state: "ready", reply: null, needsOwner: true });
    expect(at("afternoon")).toMatchObject({ state: "ready", reply: "Cakes for $45. Pickup only." });
    // One failure is that line's only: tried once more, then left out.
    expect(at("night").state).toBe("waiting");
    expect(await write("night", fakeLlm({ fail: true }))).toBe(true);
    expect(await write("night", fakeLlm())).toBe(false);
    expect(
      (await loadSnapshot(db, tenantId)).day!.lines.find((l) => l.slot === "night")!.state,
    ).toBe("failed");
    // Two taps at once: one write.
    expect(await write("morning", fakeLlm())).toBe(false);
  });

  it("only a post they said looks good waits after connecting", async () => {
    expect(await loadApprovedPost(db, tenantId)).toBeNull();
    await db
      .from("day_lines")
      .update({ approved_at: new Date().toISOString() })
      .eq("tenant_id", tenantId)
      .eq("channel", "post");
    expect(await loadApprovedPost(db, tenantId)).toMatchObject({
      text: "Cakes for $45. Pickup only.",
      photo: null,
      things: 1,
    });
  });
});
