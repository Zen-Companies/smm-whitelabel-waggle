import "server-only";
import * as Sentry from "@sentry/nextjs";
import { writeAudit } from "@/lib/audit";
import type { LlmClient } from "@/lib/llm";
import type { Json } from "@/lib/supabase/database.types";
import type { ServiceClient } from "@/lib/supabase/service";
import { readSite, type FetchDeps } from "@/lib/web-read";
import { KB_CONTENT_MAX } from "@/features/knowledge-base/limits";
import { factsFromAnswer } from "./ai-answer";
import {
  CSV_TYPE,
  fitLines,
  OLD_OFFICE_TYPE,
  PDF_TYPE,
  STUCK_MS,
  type FoundWords,
  type ThingKind,
} from "./day";
import { deleteFiles, readFile, ZIP_TYPE } from "./files";
import { csvText, officeText } from "./office";
import { copyPdf, copyPhoto, READ_PROMPT_VERSION, readFacts, type Copied } from "./reader";
import { readVoice } from "./writer";

// Your day with Waggle (approved 17 Dec): one thing read, start to finish, after the owner added it
// (the answer to their tap has gone already; the screen asks how it's going). Its facts are saved
// "to check" and tied to it, so × takes exactly those. Files are deleted whatever happens; only
// photos of their work stay. Ids and counts only in logs and audit rows (rule 10).

/** A website's pages (5 at most) stop loading here. */
const SITE_BUDGET_MS = 20_000;

export interface ReadDeps {
  db: ServiceClient;
  /** Null: no AI, or this month's AI is used up. */
  llm: LlmClient | null;
  fetch: FetchDeps;
}

export interface ThingToRead {
  id: string;
  tenantId: string;
  actor: string;
  kind: ThingKind;
  /** The address to open (link), what the owner wrote or said (words), or their AI's answer. */
  source: string | null;
  paths: string[];
}

interface Got {
  text: string;
  /** Photos of their work, kept. */
  work: string[];
  readable: boolean;
  /** An old .doc or .xls: the owner can save it another way. */
  old?: boolean;
}

/** One document's words: a PDF copied by the AI; Word, Excel and CSV read here, with no AI. */
async function copyFile(
  llm: LlmClient,
  tenantId: string,
  file: { bytes: Uint8Array; type: string },
): Promise<Copied | "old" | null> {
  if (file.type === PDF_TYPE) return copyPdf(llm, { tenantId, bytes: file.bytes });
  if (file.type === OLD_OFFICE_TYPE) return "old";
  const text =
    file.type === ZIP_TYPE
      ? officeText(file.bytes)
      : file.type === CSV_TYPE
        ? csvText(file.bytes)
        : null;
  return text ? { about: "list", text } : null;
}

async function getText(deps: ReadDeps, llm: LlmClient, thing: ThingToRead): Promise<Got> {
  const { db } = deps;
  if (thing.kind === "words" || thing.kind === "ai") {
    return { text: thing.source ?? "", work: [], readable: true };
  }
  if (thing.kind === "file") {
    const file = thing.paths[0] ? await readFile(db, thing.paths[0]) : null;
    const got = file && (await copyFile(llm, thing.tenantId, file));
    if (got === "old") return { text: "", work: [], readable: false, old: true };
    return { text: got?.text ?? "", work: [], readable: got?.about === "list" };
  }
  if (thing.kind === "link") {
    const open = () =>
      readSite(deps.fetch, thing.source ?? "", { signal: AbortSignal.timeout(SITE_BUDGET_MS) });
    let site = await open();
    // A slow site often answers the second time. One that says no isn't asked again.
    if (!site.pages.length && site.failed !== "robots" && site.failed !== "social") {
      site = await open();
    }
    const text = site.pages
      .map((p) => [p.title, p.text].filter(Boolean).join("\n"))
      .join("\n\n")
      .trim();
    return { text, work: [], readable: !!text };
  }
  const copied = await Promise.all(
    thing.paths.map(async (path): Promise<{ path: string; got: Copied | null }> => {
      try {
        const file = await readFile(db, path);
        if (!file?.type.startsWith("image/")) return { path, got: null };
        return {
          path,
          got: await copyPhoto(llm, {
            tenantId: thing.tenantId,
            bytes: file.bytes,
            mediaType: file.type,
          }),
        };
      } catch (e) {
        // One photo that can't be read doesn't lose the others.
        Sentry.captureException(e, {
          extra: { tenantId: thing.tenantId, dayThingId: thing.id, step: "day_copy" },
        });
        return { path, got: null };
      }
    }),
  );
  const work = copied.filter((c) => c.got?.about === "work").map((c) => c.path);
  const lists = copied.filter((c) => c.got?.about === "list").map((c) => c.got!.text);
  return { text: lists.join("\n"), work, readable: lists.length > 0 || work.length > 0 };
}

/** How they write, from their own website, words or AI. Not knowing it loses nothing else. */
async function voiceOf(llm: LlmClient, thing: ThingToRead, text: string): Promise<FoundWords> {
  if (thing.kind === "file" || thing.kind === "photos") return {};
  try {
    const v = await readVoice({ llm }, { tenantId: thing.tenantId, text });
    return { tone: v.label, style: v.tone, language: v.language };
  } catch (e) {
    Sentry.captureException(e, {
      extra: { tenantId: thing.tenantId, dayThingId: thing.id, step: "day_voice" },
    });
    return {};
  }
}

export async function readThing(deps: ReadDeps, thing: ThingToRead): Promise<void> {
  const { db, llm } = deps;
  let state: "read" | "failed" = "failed";
  let keep: string[] = [];
  let found: Json = {};
  let saved = 0;
  try {
    const got = llm ? await getText(deps, llm, thing) : null;
    if (got?.old) found = { why: "old" };
    if (llm && got?.readable) {
      keep = got.work;
      if (got.text) {
        // Their AI's answer in the shape the prompt asks for needs no reading by ours.
        const given = thing.kind === "ai" ? factsFromAnswer(got.text) : null;
        const [read, voice] = await Promise.all([
          given ?? readFacts(llm, { tenantId: thing.tenantId, text: got.text }),
          voiceOf(llm, thing, got.text),
        ]);
        if (given?.style) voice.style = given.style;
        // The owner's own words always count, even when no fact could be picked from them.
        const facts =
          read.facts.length || thing.kind !== "words"
            ? read.facts
            : [{ title: "What you told me", content: got.text, kind: "answer" as const }];
        if (facts.length) {
          const { data, error } = await db
            .from("kb_entries")
            .insert(
              facts.map((f) => ({
                tenant_id: thing.tenantId,
                title: f.title,
                content: fitLines(f.content, KB_CONTENT_MAX),
                needs_check: true,
                found_kind: f.kind,
                found_source: thing.kind === "link" ? "website" : "owner_demo",
                found_url: thing.kind === "link" ? thing.source?.slice(0, 500) : null,
                day_thing_id: thing.id,
              })),
            )
            .select("id");
          // Removed while it was being read: its facts have nothing to belong to.
          if (error && error.code !== "23503") {
            throw new Error(`day: saving facts failed: ${error.code}`);
          }
          saved = data?.length ?? 0;
        }
        found = { ...read.found, ...voice } as Json;
        // A website with almost no text gives no facts: it couldn't be read (3b).
        state = saved || keep.length ? "read" : "failed";
      } else state = "read";
    }
  } catch (e) {
    Sentry.captureException(e, {
      extra: { tenantId: thing.tenantId, dayThingId: thing.id, step: "day_read" },
    });
    keep = [];
  }
  // Files are read, then deleted: before the thing says "Read".
  let left: string[] = [];
  try {
    await deleteFiles(
      db,
      thing.paths.filter((p) => !keep.includes(p)),
    );
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId: thing.tenantId, dayThingId: thing.id } });
    left = thing.paths.filter((p) => !keep.includes(p)); // The sweep tries again.
  }
  const { data: row } = await db
    .from("day_things")
    .update({ state, found, paths: left, work_paths: keep })
    .eq("id", thing.id)
    .select("id");
  if (!row?.length) {
    // × while it was being read: nothing of it stays.
    await deleteFiles(db, thing.paths).catch((e: unknown) =>
      Sentry.captureException(e, { extra: { tenantId: thing.tenantId, step: "day_read_gone" } }),
    );
    return;
  }
  await writeAudit(db, {
    tenantId: thing.tenantId,
    action: "day_thing_read",
    actor: thing.actor,
    details: {
      dayThingId: thing.id,
      kind: thing.kind,
      state,
      facts: saved,
      photosKept: keep.length,
      version: READ_PROMPT_VERSION,
    },
  });
}

/**
 * The minute job: a page closed during an upload, or a read that was stopped, leaves files behind.
 * They're deleted and the thing says it couldn't be read. Returns how many were cleaned.
 */
export async function sweepDayFiles(
  db: ServiceClient,
  opts: { now?: Date; limit?: number; tenantId?: string } = {},
): Promise<number> {
  // An upload of 10 MB on a slow phone gets a while; a read never takes this long.
  const before = new Date((opts.now ?? new Date()).getTime() - 5 * STUCK_MS).toISOString();
  let query = db
    .from("day_things")
    .select("id, state, paths")
    .or("state.in.(uploading,reading),paths.neq.{}")
    .lt("updated_at", before)
    .limit(opts.limit ?? 20);
  if (opts.tenantId) query = query.eq("tenant_id", opts.tenantId);
  const { data, error } = await query;
  if (error) throw new Error(`day files: sweep lookup failed: ${error.message}`);
  let cleaned = 0;
  for (const t of data ?? []) {
    try {
      await deleteFiles(db, t.paths);
      await db
        .from("day_things")
        .update({ paths: [], ...(t.state === "read" ? {} : { state: "failed" }) })
        .eq("id", t.id);
      cleaned += 1;
    } catch (e) {
      Sentry.captureException(e, { extra: { dayThingId: t.id, step: "day_sweep" } });
    }
  }
  return cleaned;
}
