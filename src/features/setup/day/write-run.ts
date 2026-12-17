import "server-only";
import * as Sentry from "@sentry/nextjs";
import { generateDraft } from "@/features/drafting";
import { inventedNumbers } from "@/features/publishing/client";
import { writeAudit } from "@/lib/audit";
import type { LlmClient } from "@/lib/llm";
import type { ServiceClient } from "@/lib/supabase/service";
import type { VoiceProfile } from "@/lib/voice/profile";
import { writeFirstPost } from "../first-post-run";
import type { ChatTurn } from "../try-first";
import {
  addedCurrency,
  businessNameOf,
  LINE_TRIES,
  linesOf,
  STUCK_MS,
  type FactRow,
  type ThingFacts,
} from "./day";
import { loadDayFacts, loadLine, loadThings, type LineRow } from "./store";
import { DAY_PROMPT_VERSION, planDay } from "./writer";

// Your day with Waggle (approved 17 Dec): the day, written. The questions come from planDay
// (writer.ts), every answer from the real reply engine on the owner's facts only, the post from the
// first-post writer. Nothing here sends anything to anyone.

interface Deps {
  db: ServiceClient;
  llm: LlmClient;
}
interface Who {
  tenantId: string;
  userId: string;
}

/** No platform is known yet: short enough for nearly all of them. */
const POST_MAX = 500;

const nameFor = (things: readonly ThingFacts[]) => businessNameOf(things) ?? "the business";

/** How they write, for the style of a reply only (never facts). */
const voiceFor = (things: readonly ThingFacts[]): VoiceProfile | null => {
  const tone = things.map((t) => t.found.tone).find(Boolean);
  return tone ? { tone, examples: [] } : null;
};

const factsKey = (facts: readonly FactRow[]) =>
  JSON.stringify(facts.map((f) => [f.id, f.title, f.content]));

export type StartResult = { ok: true } | { ok: false; reason: "thin" | "failed" };

/** A new day in place of the last one: its questions planned, each line waiting to be written. */
export async function planNewDay(deps: Deps, who: Who, weekday: number): Promise<StartResult> {
  const { db, llm } = deps;
  const { tenantId } = who;
  const [things, facts] = await Promise.all([loadThings(db, tenantId), loadDayFacts(db, tenantId)]);
  const read = things.filter((t) => t.state === "read");
  if (!facts.some((f) => f.thingId)) return { ok: false, reason: "thin" };
  const photo = read.flatMap((t) => t.workPaths)[0] ?? null;
  const plan = await planDay(
    { llm },
    {
      tenantId,
      businessName: nameFor(read),
      facts: facts.map((f) => ({ title: f.title, content: f.content })),
      hasWorkPhoto: !!photo,
    },
  );
  const lines = linesOf(plan);
  if (!lines.length) return { ok: false, reason: "thin" };
  // Fixed or added while it was planned: this one is already old.
  const stale = factsKey(await loadDayFacts(db, tenantId)) !== factsKey(facts);

  const { error: clearError } = await db.from("day_previews").delete().eq("tenant_id", tenantId);
  if (clearError) throw new Error(`day: clearing the last day failed: ${clearError.message}`);
  const { error: dayError } = await db
    .from("day_previews")
    .insert({ tenant_id: tenantId, weekday, stale });
  if (dayError) throw new Error(`day: saving the day failed: ${dayError.message}`);
  const { error } = await db.from("day_lines").insert(
    lines.map((l) => ({
      tenant_id: tenantId,
      slot: l.slot,
      channel: l.channel,
      question: l.question,
      needs_owner: l.needsOwner,
      // The one for the owner is ready as it is: Waggle won't guess it.
      state: l.needsOwner ? "ready" : "waiting",
      photo_path: l.channel === "post" ? photo : null,
    })),
  );
  if (error) throw new Error(`day: saving the lines failed: ${error.message}`);
  await writeAudit(db, {
    tenantId,
    action: "day_written",
    actor: who.userId,
    details: { version: DAY_PROMPT_VERSION, lines: lines.length, facts: facts.length, photo: !!photo },
  });
  return { ok: true };
}

export type Answer = { reply: string; needsOwner: false } | { reply: null; needsOwner: true };

/**
 * One customer question, answered by the real reply engine from these facts only. Anything the
 * facts don't cover, and any price or currency they don't have, is the owner's to answer.
 */
export async function answerFrom(
  deps: Deps,
  input: {
    tenantId: string;
    channel: "message" | "comment";
    question: string;
    facts: readonly FactRow[];
    things: readonly ThingFacts[];
    /** The conversation so far, oldest first: context, never facts. */
    history?: ChatTurn[];
  },
): Promise<Answer> {
  const { facts } = input;
  const draft = await generateDraft(deps, {
    tenantId: input.tenantId,
    businessName: nameFor(input.things),
    kind: input.channel === "comment" ? "comment" : "dm",
    category: "faq",
    text: input.question,
    facts: facts.map((f) => ({ id: f.id, title: f.title, content: f.content, similarity: 1 })),
    voice: voiceFor(input.things),
    signal: () => AbortSignal.timeout(30_000),
    ...(input.history?.length ? { history: input.history } : {}),
  });
  const reply = draft.result.reply.trim();
  const sources = facts.map((f) => `${f.title} ${f.content}`);
  const safe =
    !draft.needsHuman &&
    !!reply &&
    !inventedNumbers(reply, sources).length &&
    !addedCurrency(reply, sources);
  return safe ? { reply, needsOwner: false } : { reply: null, needsOwner: true };
}

/** Takes a line to write, once: null when it's done, being written, or tried enough. */
export async function claimLine(
  db: ServiceClient,
  tenantId: string,
  lineId: string,
  now = new Date(),
): Promise<LineRow | null> {
  const line = await loadLine(db, tenantId, lineId);
  if (!line) return null;
  const stuck =
    line.state === "writing" && now.getTime() - Date.parse(line.updated_at) > STUCK_MS;
  if (line.state !== "waiting" && !stuck) return null;
  if (line.attempts >= LINE_TRIES) {
    await db.from("day_lines").update({ state: "failed" }).eq("id", line.id);
    return null;
  }
  const { data } = await db
    .from("day_lines")
    .update({ state: "writing", attempts: line.attempts + 1 })
    .eq("id", line.id)
    .eq("attempts", line.attempts)
    .select("id");
  return data?.length ? { ...line, state: "writing", attempts: line.attempts + 1 } : null;
}

/** Writes a claimed line. A failure is this line's only: tried once more, then left out. */
export async function writeLine(deps: Deps, who: Who, line: LineRow): Promise<void> {
  const { db, llm } = deps;
  const { tenantId } = who;
  try {
    const [things, facts] = await Promise.all([
      loadThings(db, tenantId),
      loadDayFacts(db, tenantId),
    ]);
    const read = things.filter((t) => t.state === "read");
    let done: { reply: string | null; needs_owner: boolean };
    if (line.channel === "post") {
      const result = await writeFirstPost(
        { db, llm },
        {
          tenantId,
          actor: who.userId,
          businessName: nameFor(read),
          tag: "brand",
          mode: "write",
          idea: line.question,
          current: "",
          hasPhoto: !!line.photo_path,
          facts: facts.slice(0, 20).map((f) => ({ label: f.title, value: f.content.slice(0, 600) })),
          maxLength: POST_MAX,
        },
      );
      if (!result.ok) throw new Error(`day post: ${result.reason}`);
      const sources = [line.question, ...facts.map((f) => f.content)];
      if (addedCurrency(result.text, sources)) throw new Error("day post: currency added");
      done = { reply: result.text, needs_owner: false };
    } else {
      const a = await answerFrom(deps, {
        tenantId,
        channel: line.channel,
        question: line.question,
        facts,
        things: read,
      });
      done = { reply: a.reply, needs_owner: a.needsOwner };
    }
    const { error } = await db
      .from("day_lines")
      .update({ ...done, state: "ready" })
      .eq("id", line.id);
    if (error) throw new Error(`day: saving a line failed: ${error.message}`);
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId, dayLineId: line.id, step: "day_line" } });
    await db
      .from("day_lines")
      .update({ state: line.attempts >= LINE_TRIES ? "failed" : "waiting" })
      .eq("id", line.id);
  }
}
