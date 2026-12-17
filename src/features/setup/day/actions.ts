"use server";

import * as Sentry from "@sentry/nextjs";
import { after } from "next/server";
import { z } from "zod";
import { PASTE_MAX } from "@/features/ai-setup";
import { saveAnswer } from "@/features/knowledge-base";
import { POST_TEXT_MAX } from "@/features/publishing";
import { getTenantFor, openBrandOrgId } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import { getMailer } from "@/lib/email/mailer";
import { markFactChecked } from "@/lib/facts";
import { recordJourney, type JourneyStep } from "@/lib/journey";
import { PLATFORM_IDS, type PlatformId } from "@/lib/social/platforms";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { getFetchDeps, isSocialSite, normaliseTypedUrl } from "@/lib/web-read";
import { makeBrandForTry } from "../actions";
import { CHECK_WITH_OWNER, threadSchema } from "../try-first";
import { flagHeavyUse } from "../try-first-store";
import {
  ANSWER_MAX,
  conflictsOf,
  DAYS_PER_DAY,
  EMAILS_PER_HOUR,
  EXTRA_WORDS,
  filesProblem,
  isBusy,
  itemsOf,
  LABEL_MAX,
  OLD_OFFICE_TYPE,
  photosLabel,
  READS_PER_DAY,
  settleConflict,
  THINGS_MAX,
  WORDS_MAX,
  type DaySnapshot,
} from "./day";
import { dayEmail } from "./email";
import { deleteFiles, newPath, signUploads } from "./files";
import { readThing, type ThingToRead } from "./read-run";
import {
  countSteps,
  dayLlm,
  loadDayFacts,
  loadLine,
  loadSnapshot,
  loadThings,
  markStale,
} from "./store";
import { answerFrom, claimLine, planNewDay, writeLine } from "./write-run";

// Your day with Waggle (approved 17 Dec): the screens' server calls. Owners and Admins of the open
// business (brand.settings); zod on every input; every change audited with ids and counts, never
// the owner's words (rules 10, 11). Nothing is sent to anyone from here. Slow work runs after the
// answer (a browser runs server actions one at a time), and the screen asks loadDay how it goes.

const DAY_MS = 24 * 60 * 60_000;
const HOUR_MS = 60 * 60_000;

type Failed = { ok: false; reason: "failed" };
const FAILED: Failed = { ok: false, reason: "failed" };

const tenantNow = () => getTenantFor("brand.settings");
/**
 * The open business, or null when there's none yet: nothing readable was added so far (QA, 17 Dec:
 * a bad first link sent the owner to Connect, because the tenant lookup redirects without one).
 */
const open = async () => ((await openBrandOrgId()) ? tenantNow() : null);
type Tenant = NonNullable<Awaited<ReturnType<typeof open>>>;

/** The open business, made quietly (no profile on our social layer) if there's none yet. */
async function openOrMake() {
  await makeBrandForTry();
  return tenantNow();
}

const step = (
  tenant: Tenant,
  name: JourneyStep,
  details: Record<string, string | number | boolean | null> = {},
) =>
  recordJourney(getServiceClient(), {
    userId: tenant.userId,
    organizationId: tenant.organizationId,
    tenantId: tenant.id,
    step: name,
    details,
  });

const report = (e: unknown, tenantId: string, where: string) =>
  Sentry.captureException(e, { extra: { tenantId, step: where } });

/** How it's going: asked every moment or so while something is being read or written. */
export async function loadDay(): Promise<DaySnapshot | null> {
  const tenant = await open();
  if (!tenant) return null;
  try {
    return await loadSnapshot(getServiceClient(), tenant.id);
  } catch (e) {
    report(e, tenant.id, "day_load");
    return null;
  }
}

// --- 2 · Show Waggle your business -----------------------------------------------------------------

export type AddResult =
  | { ok: true; id: string }
  | { ok: false; reason: "thin" | "link" | "full" | "limit" | "type" | "size" | "failed" };

/** A link ("sweetbee.com"; url null: one Waggle can't open), or null for the owner's words. */
function asLink(text: string): { url: string | null; label: string } | null {
  if (/\s/.test(text) || !/^(https?:\/\/|[^@]+\.[a-z]{2,}(\/|$|\?|#|:))/i.test(text)) return null;
  const url = normaliseTypedUrl(text);
  if (!url || isSocialSite(url)) return { url: null, label: text };
  const u = new URL(url);
  const path = u.pathname.replace(/\/$/, "");
  return { url, label: `${u.hostname.replace(/^www\./, "")}${path}`.slice(0, 200) };
}

async function roomFor(tenant: Tenant, items: number): Promise<"full" | "limit" | null> {
  const db = getServiceClient();
  const [things, today] = await Promise.all([
    loadThings(db, tenant.id),
    countSteps(db, { userId: tenant.userId, step: "day_thing_added", ms: DAY_MS }),
  ]);
  if (itemsOf(things) + items > THINGS_MAX) return "full";
  return today + items > READS_PER_DAY ? "limit" : null;
}

async function added(tenant: Tenant, id: string, kind: string, items: number) {
  const db = getServiceClient();
  await Promise.all([
    step(tenant, "day_thing_added", { kind, items }),
    writeAudit(db, {
      tenantId: tenant.id,
      action: "day_thing_added",
      actor: tenant.userId,
      details: { dayThingId: id, kind, items },
    }),
    markStale(db, tenant.id),
  ]);
}

/** Reads it after the answer has gone; the thing's own state says how it went. */
function readLater(tenant: Tenant, thing: Omit<ThingToRead, "tenantId" | "actor">) {
  after(async () => {
    const db = getServiceClient();
    await readThing(
      { db, llm: await dayLlm(db, tenant.id), fetch: getFetchDeps() },
      { ...thing, tenantId: tenant.id, actor: tenant.userId },
    ).catch((e: unknown) => report(e, tenant.id, "day_read"));
    await flagHeavyUse(db, { tenantId: tenant.id, userId: tenant.userId });
  });
}

/** One thing that's text already: saved, then read after the answer has gone. */
async function addText(
  kind: "link" | "words" | "ai",
  label: string,
  source: string,
): Promise<AddResult> {
  const tenant = await openOrMake();
  if (!tenant) return FAILED;
  try {
    const full = await roomFor(tenant, 1);
    if (full) return { ok: false, reason: full };
    const { data, error } = await getServiceClient()
      .from("day_things")
      .insert({
        tenant_id: tenant.id,
        created_by: tenant.userId,
        kind,
        label: label.slice(0, LABEL_MAX),
        state: "reading",
      })
      .select("id")
      .single();
    if (error) throw new Error(`day: adding failed: ${error.code}`);
    await added(tenant, data.id, kind, 1);
    readLater(tenant, { id: data.id, kind, source, paths: [] });
    return { ok: true, id: data.id };
  } catch (e) {
    report(e, tenant.id, "day_add");
    return FAILED;
  }
}

/** "Ask my AI": what their own AI answered, one thing on the list. */
export async function addAiAnswer(input: unknown): Promise<AddResult> {
  const parsed = z.string().trim().max(PASTE_MAX).safeParse(input);
  if (!parsed.success) return FAILED;
  if (parsed.data.split(/\s+/).length < 2) return { ok: false, reason: "thin" };
  return addText("ai", EXTRA_WORDS.aiLabel, parsed.data);
}

/** "Add": a link or a few words (typed or said), saved and read at once. */
export async function addTyped(input: unknown): Promise<AddResult> {
  const parsed = z.string().trim().max(WORDS_MAX).safeParse(input);
  if (!parsed.success) return FAILED;
  const text = parsed.data;
  const link = text ? asLink(text) : null;
  if (link && !link.url) return { ok: false, reason: "link" };
  if (!link && text.split(/\s+/).length < 2) return { ok: false, reason: "thin" };
  return link ? addText("link", link.label, link.url!) : addText("words", text, text);
}

const filesSchema = z.object({
  kind: z.enum(["photos", "file"]),
  files: z
    .array(
      z.object({
        name: z.string().max(300),
        type: z.string().max(100),
        size: z.number().int().nonnegative(),
      }),
    )
    .min(1)
    .max(50),
});

export type AddFilesResult =
  | { ok: true; id: string; uploads: { path: string; token: string }[] }
  | Exclude<AddResult, { ok: true }>;

/**
 * "Photos" and "A file": the thing is saved first, then the browser uploads with the one-time links
 * given here and calls filesUploaded. A page closed in between is cleaned up by the minute job. An
 * old .doc or .xls is never uploaded: it goes on the list as one that couldn't be read (3b).
 */
export async function addFiles(input: unknown): Promise<AddFilesResult> {
  const parsed = filesSchema.safeParse(input);
  if (!parsed.success) return FAILED;
  const { kind, files } = parsed.data;
  const problem = kind === "file" && files.length > 1 ? "type" : filesProblem(kind, files, 0);
  if (problem) return { ok: false, reason: problem };
  const tenant = await openOrMake();
  if (!tenant) return FAILED;
  const db = getServiceClient();
  try {
    const full = await roomFor(tenant, files.length);
    if (full) return { ok: false, reason: full };
    const old = files[0]!.type === OLD_OFFICE_TYPE;
    const paths = old ? [] : files.map((f) => newPath(tenant.id, f.type));
    const uploads = await signUploads(db, paths);
    const { data, error } = await db
      .from("day_things")
      .insert({
        tenant_id: tenant.id,
        created_by: tenant.userId,
        kind,
        label:
          kind === "photos"
            ? photosLabel(files.length)
            : files[0]!.name.replace(/\s+/g, " ").trim().slice(0, 120) || "file",
        state: old ? "failed" : "uploading",
        ...(old ? { found: { why: "old" } } : {}),
        items: files.length,
        paths,
      })
      .select("id")
      .single();
    if (error) throw new Error(`day: adding files failed: ${error.code}`);
    await added(tenant, data.id, kind, files.length);
    return { ok: true, id: data.id, uploads };
  } catch (e) {
    report(e, tenant.id, "day_add_files");
    return FAILED;
  }
}

/** The browser has uploaded them: read now. One that didn't arrive is simply not there. */
export async function filesUploaded(input: unknown): Promise<{ ok: boolean }> {
  const id = z.uuid().safeParse(input);
  const tenant = id.success ? await open() : null;
  if (!id.success || !tenant) return { ok: false };
  const { data } = await getServiceClient()
    .from("day_things")
    .update({ state: "reading" })
    .eq("id", id.data)
    .eq("tenant_id", tenant.id)
    .eq("state", "uploading")
    .select("id, kind, paths");
  const row = data?.[0];
  if (!row) return { ok: false };
  readLater(tenant, {
    id: row.id,
    kind: row.kind as "photos" | "file",
    source: null,
    paths: row.paths,
  });
  return { ok: true };
}

/** ×: the thing, exactly its facts, its files, and the day that was made with it. */
export async function removeThing(input: unknown): Promise<{ ok: boolean }> {
  const id = z.uuid().safeParse(input);
  const tenant = id.success ? await open() : null;
  if (!id.success || !tenant) return { ok: false };
  const db = getServiceClient();
  try {
    const { data: row } = await db
      .from("day_things")
      .select("id, kind, items, paths, work_paths")
      .eq("id", id.data)
      .eq("tenant_id", tenant.id)
      .maybeSingle();
    if (!row) return { ok: true };
    // The files first: if storage refuses, the row still knows about them and × can be tapped again.
    await deleteFiles(db, [...row.paths, ...row.work_paths]);
    const { error: dayError } = await db.from("day_previews").delete().eq("tenant_id", tenant.id);
    if (dayError) throw new Error(`day: removing the day failed: ${dayError.message}`);
    const { error } = await db
      .from("day_things")
      .delete()
      .eq("id", row.id)
      .eq("tenant_id", tenant.id);
    if (error) throw new Error(`day: removing failed: ${error.message}`);
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "day_thing_removed",
      actor: tenant.userId,
      details: { dayThingId: row.id, kind: row.kind, items: row.items },
    });
    return { ok: true };
  } catch (e) {
    report(e, tenant.id, "day_remove");
    return { ok: false };
  }
}

// --- 3 · Getting to know {business} ------------------------------------------------------------------

const fixSchema = z.object({
  ref: z.union([z.enum(["name", "tone"]), z.uuid()]),
  value: z.string().trim().max(4000),
});

/** "Something wrong? Tap it.": the owner's version, or nothing when they empty it. */
export async function fixFinding(input: unknown): Promise<{ ok: boolean }> {
  const parsed = fixSchema.safeParse(input);
  const tenant = parsed.success ? await open() : null;
  if (!parsed.success || !tenant) return { ok: false };
  const { ref, value } = parsed.data;
  const db = getServiceClient();
  try {
    if (ref === "name" || ref === "tone") {
      const things = await loadThings(db, tenant.id);
      for (const t of things.filter((x) => x.found[ref])) {
        const said = value.slice(0, 120) || null;
        const { error } = await db
          .from("day_things")
          // How they talk, in their own words, is also how the writer writes.
          .update({
            found: { ...t.found, [ref]: said, ...(ref === "tone" ? { style: said } : {}) },
          })
          .eq("id", t.id);
        if (error) throw new Error(`day: fixing failed: ${error.message}`);
      }
    } else {
      const facts = await loadDayFacts(db, tenant.id);
      if (!facts.some((f) => f.id === ref && f.thingId)) return { ok: false };
      const table = db.from("kb_entries");
      const { error } = value
        ? await table.update({ content: value }).eq("id", ref).eq("tenant_id", tenant.id)
        : await table.delete().eq("id", ref).eq("tenant_id", tenant.id);
      if (error) throw new Error(`day: fixing failed: ${error.message}`);
      // The owner's own words now: nothing left to check.
      if (value) {
        await markFactChecked(db, {
          tenantId: tenant.id,
          kbEntryId: ref,
          userId: tenant.userId,
          via: "edited",
        });
      }
    }
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "day_finding_fixed",
      actor: tenant.userId,
      details:
        ref === "name" || ref === "tone" ? { what: ref } : { kbEntryId: ref, removed: !value },
    });
    await markStale(db, tenant.id);
    return { ok: true };
  } catch (e) {
    report(e, tenant.id, "day_fix");
    return { ok: false };
  }
}

/** "Which price is right?": the owner's pick stays; the other thing loses that price or its hours. */
export async function settle(input: unknown): Promise<{ ok: boolean }> {
  const parsed = z.object({ key: z.string().min(1).max(200), factId: z.uuid() }).safeParse(input);
  const tenant = parsed.success ? await open() : null;
  if (!parsed.success || !tenant) return { ok: false };
  const db = getServiceClient();
  try {
    const [things, facts] = await Promise.all([
      loadThings(db, tenant.id),
      loadDayFacts(db, tenant.id),
    ]);
    const conflict = conflictsOf(things, facts).find((c) => c.key === parsed.data.key);
    if (!conflict?.options.some((o) => o.factId === parsed.data.factId)) return { ok: false };
    const changes = settleConflict(conflict, parsed.data.factId, facts);
    for (const c of changes) {
      const table = db.from("kb_entries");
      const { error } =
        c.content === null
          ? await table.delete().eq("id", c.id).eq("tenant_id", tenant.id)
          : await table.update({ content: c.content }).eq("id", c.id).eq("tenant_id", tenant.id);
      if (error) throw new Error(`day: settling failed: ${error.message}`);
    }
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "day_conflict_settled",
      actor: tenant.userId,
      details: { kind: conflict.kind, kbEntryId: parsed.data.factId, changed: changes.length },
    });
    await markStale(db, tenant.id);
    return { ok: true };
  } catch (e) {
    report(e, tenant.id, "day_settle");
    return { ok: false };
  }
}

// --- 4 · Your {weekday} with Waggle --------------------------------------------------------------------

export type StartDayResult =
  | { ok: true; day: DaySnapshot }
  | { ok: false; reason: "reading" | "conflict" | "thin" | "limit" | "failed" };

/**
 * "Show me my day": the same day again when nothing changed, else a new one. Waits for what's still
 * being read, and never starts while two things disagree.
 */
export async function startDay(input: unknown): Promise<StartDayResult> {
  const parsed = z.object({ weekday: z.number().int().min(0).max(6) }).safeParse(input);
  const tenant = parsed.success ? await open() : null;
  if (!parsed.success || !tenant) return FAILED;
  const db = getServiceClient();
  try {
    const now = await loadSnapshot(db, tenant.id);
    if (now.things.some(isBusy)) return { ok: false, reason: "reading" };
    if (now.conflicts.length) return { ok: false, reason: "conflict" };
    if (now.day && !now.day.stale && now.day.lines.some((l) => l.state !== "failed")) {
      return { ok: true, day: now };
    }
    if (!now.things.some((t) => t.state === "read")) return { ok: false, reason: "thin" };
    const today = await countSteps(db, { userId: tenant.userId, step: "day_written", ms: DAY_MS });
    if (today >= DAYS_PER_DAY) return { ok: false, reason: "limit" };
    const llm = await dayLlm(db, tenant.id);
    if (!llm) return FAILED;
    // Counted before the AI is called, so a failing day can't be asked for without end.
    await step(tenant, "day_written");
    const r = await planNewDay(
      { db, llm },
      { tenantId: tenant.id, userId: tenant.userId },
      parsed.data.weekday,
    );
    if (!r.ok) return r;
    return { ok: true, day: await loadSnapshot(db, tenant.id) };
  } catch (e) {
    report(e, tenant.id, "day_start");
    return FAILED;
  }
}

/** One line, written after the answer has gone: lines arrive on their own, and so do failures. */
export async function writeDayLine(input: unknown): Promise<{ ok: boolean }> {
  const id = z.uuid().safeParse(input);
  const tenant = id.success ? await open() : null;
  if (!id.success || !tenant) return { ok: false };
  const db = getServiceClient();
  try {
    const line = await claimLine(db, tenant.id, id.data);
    if (!line) return { ok: true };
    after(async () => {
      const llm = await dayLlm(db, tenant.id);
      if (!llm) {
        await db.from("day_lines").update({ state: "failed" }).eq("id", line.id);
        return;
      }
      await writeLine({ db, llm }, { tenantId: tenant.id, userId: tenant.userId }, line);
      await flagHeavyUse(db, { tenantId: tenant.id, userId: tenant.userId });
    });
    return { ok: true };
  } catch (e) {
    report(e, tenant.id, "day_line_start");
    return { ok: false };
  }
}

/** The whole day is on the screen: how long it took, once per day written. */
export async function dayShown(input: unknown): Promise<void> {
  const parsed = z
    .object({ seconds: z.number().min(0).max(3600), lines: z.number().int().min(0).max(5) })
    .safeParse(input);
  const tenant = parsed.success ? await open() : null;
  if (!parsed.success || !tenant) return;
  const { data } = await getServiceClient()
    .from("day_previews")
    .update({ shown_at: new Date().toISOString() })
    .eq("tenant_id", tenant.id)
    .is("shown_at", null)
    .select("tenant_id");
  if (!data?.length) return;
  await step(tenant, "day_shown", {
    seconds: Math.round(parsed.data.seconds),
    lines: parsed.data.lines,
  });
}

/** Send: only the preview changes. Nothing goes to anyone. */
export async function sendLine(input: unknown): Promise<{ ok: boolean }> {
  const id = z.uuid().safeParse(input);
  const tenant = id.success ? await open() : null;
  if (!id.success || !tenant) return { ok: false };
  const db = getServiceClient();
  const { data } = await db
    .from("day_lines")
    .update({ sent_at: new Date().toISOString() })
    .eq("id", id.data)
    .eq("tenant_id", tenant.id)
    .neq("channel", "post")
    .not("reply", "is", null)
    .select("id");
  if (!data?.length) return { ok: false };
  await writeAudit(db, {
    tenantId: tenant.id,
    action: "day_preview_send_tapped",
    actor: tenant.userId,
    details: { dayLineId: id.data, preview: true },
  });
  return { ok: true };
}

const postSchema = z.object({
  id: z.uuid(),
  /** Change it: the owner's version. */
  text: z.string().trim().min(1).max(POST_TEXT_MAX).optional(),
  /** Looks good. */
  approve: z.boolean().optional(),
});

/** The post: "Looks good" keeps it for after connecting; "Change it" saves the owner's words. */
export async function savePost(input: unknown): Promise<{ ok: boolean }> {
  const parsed = postSchema.safeParse(input);
  const tenant = parsed.success ? await open() : null;
  if (!parsed.success || !tenant) return { ok: false };
  const { id, text, approve } = parsed.data;
  if (!text && !approve) return { ok: false };
  const db = getServiceClient();
  const { data } = await db
    .from("day_lines")
    .update({
      ...(text ? { reply: text } : {}),
      ...(approve ? { approved_at: new Date().toISOString() } : {}),
    })
    .eq("id", id)
    .eq("tenant_id", tenant.id)
    .eq("channel", "post")
    .not("reply", "is", null)
    .select("id");
  if (!data?.length) return { ok: false };
  await writeAudit(db, {
    tenantId: tenant.id,
    action: approve ? "day_post_approved" : "day_post_changed",
    actor: tenant.userId,
    details: { dayLineId: id },
  });
  if (approve) await step(tenant, "day_post_approved");
  return { ok: true };
}

// --- 5 · Be the customer, 6 · Teach it one thing ------------------------------------------------------

const askSchema = z.object({
  question: z.string().trim().min(1).max(300),
  history: threadSchema,
});

/** A reply in the conversation inside a message: the real reply engine, the owner's facts only. */
export async function askInDay(input: unknown): Promise<{ ok: true; reply: string } | Failed> {
  const parsed = askSchema.safeParse(input);
  const tenant = parsed.success ? await open() : null;
  if (!parsed.success || !tenant) return FAILED;
  const db = getServiceClient();
  try {
    const llm = await dayLlm(db, tenant.id);
    if (!llm) return FAILED;
    const [things, facts] = await Promise.all([
      loadThings(db, tenant.id),
      loadDayFacts(db, tenant.id),
    ]);
    const a = await answerFrom(
      { db, llm },
      { tenantId: tenant.id, channel: "message", facts, things, ...parsed.data },
    );
    await step(tenant, "day_answered", { checked: a.needsOwner });
    await flagHeavyUse(db, { tenantId: tenant.id, userId: tenant.userId });
    return { ok: true, reply: a.reply ?? CHECK_WITH_OWNER };
  } catch (e) {
    report(e, tenant.id, "day_ask");
    return FAILED;
  }
}

const teachSchema = z.object({ id: z.uuid(), answer: z.string().trim().min(1).max(ANSWER_MAX) });
const titleKey = (s: string) => s.slice(0, 120).trim().toLowerCase();

/**
 * "Tell Waggle": the owner's answer is saved as a fact (theirs, so nothing to check), and the reply
 * to that question is written with it. When the AI can't, the owner's own words are the reply.
 */
export async function teachLine(input: unknown): Promise<{ ok: boolean }> {
  const parsed = teachSchema.safeParse(input);
  const tenant = parsed.success ? await open() : null;
  if (!parsed.success || !tenant) return { ok: false };
  const db = getServiceClient();
  const { answer } = parsed.data;
  try {
    const line = await loadLine(db, tenant.id, parsed.data.id);
    if (!line || (!line.needs_owner && !line.check_first)) return { ok: false };
    const before = await loadDayFacts(db, tenant.id);
    const same = before.find((f) => !f.thingId && titleKey(f.title) === titleKey(line.question));
    const saved = await saveAnswer(db, {
      tenantId: tenant.id,
      actor: tenant.userId,
      id: line.kb_entry_id ?? same?.id,
      question: line.question,
      answer,
    });
    if (!saved.ok) return { ok: false };
    let reply: string | null = null;
    try {
      const llm = await dayLlm(db, tenant.id);
      if (llm) {
        const [things, facts] = await Promise.all([
          loadThings(db, tenant.id),
          loadDayFacts(db, tenant.id),
        ]);
        const a = await answerFrom(
          { db, llm },
          { tenantId: tenant.id, channel: "message", question: line.question, facts, things },
        );
        reply = a.held ? null : a.reply;
      }
    } catch (e) {
      report(e, tenant.id, "day_teach_reply");
    }
    const { error } = await db
      .from("day_lines")
      .update({
        reply: reply ?? answer,
        kb_entry_id: saved.id,
        state: "ready",
        needs_owner: true,
        check_first: false,
      })
      .eq("id", line.id)
      .eq("tenant_id", tenant.id);
    if (error) throw new Error(`day: saving the reply failed: ${error.message}`);
    await step(tenant, "day_taught");
    await flagHeavyUse(db, { tenantId: tenant.id, userId: tenant.userId });
    return { ok: true };
  } catch (e) {
    report(e, tenant.id, "day_teach");
    return { ok: false };
  }
}

// --- 7 · They choose the place ---------------------------------------------------------------------------

/** Which place they tapped, for our numbers only. */
export async function dayConnectTapped(input: unknown): Promise<void> {
  if (!PLATFORM_IDS.includes(input as PlatformId)) return;
  const tenant = await open();
  if (tenant) await step(tenant, "day_connect_tapped", { platform: input as PlatformId });
}

export type EmailDayResult =
  { ok: true; email: string } | { ok: false; reason: "limit" | "failed" };

/** "Email me my day": to the owner's own login address, at most EMAILS_PER_HOUR. */
export async function emailDay(): Promise<EmailDayResult> {
  const tenant = await open();
  if (!tenant) return FAILED;
  const db = getServiceClient();
  try {
    const user = await getCurrentUser();
    if (!user.email || user.id !== tenant.userId) return FAILED;
    const [now, sent] = await Promise.all([
      loadSnapshot(db, tenant.id),
      countSteps(db, { userId: tenant.userId, step: "day_emailed", ms: HOUR_MS }),
    ]);
    if (!now.day?.lines.some((l) => l.state === "ready")) return FAILED;
    if (sent >= EMAILS_PER_HOUR) return { ok: false, reason: "limit" };
    const at = new Date();
    await getMailer().send({
      to: [user.email],
      ...dayEmail({
        weekday: now.day.weekday,
        lines: now.day.lines,
        businessName: now.name,
        appUrl: process.env.APP_URL ?? "",
      }),
      // A double tap in the same minute is one email.
      idempotencyKey: `day:${tenant.id}:${tenant.userId}:${at.toISOString().slice(0, 16)}`,
    });
    await step(tenant, "day_emailed");
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "day_emailed",
      actor: tenant.userId,
      details: { lines: now.day.lines.length },
    });
    return { ok: true, email: user.email };
  } catch (e) {
    report(e, tenant.id, "day_email");
    return FAILED;
  }
}
