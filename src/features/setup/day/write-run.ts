import "server-only";
import * as Sentry from "@sentry/nextjs";
import { generateDraft } from "@/features/drafting";
import { inventedNumbers } from "@/features/publishing/client";
import { writeAudit } from "@/lib/audit";
import type { LlmClient } from "@/lib/llm";
import type { ServiceClient } from "@/lib/supabase/service";
import { factUsed } from "@/lib/facts";
import { CHECK_WITH_OWNER, type ChatTurn } from "../try-first";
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
import { DAY_PROMPT_VERSION, planDay, writeDayPost, type DayVoice } from "./writer";

// Your day with Waggle (approved 17 Dec): the day, written. The questions come from planDay
// and the post from writeDayPost (writer.ts), every answer from the real reply engine on the owner's
// facts only. Nothing here sends anything to anyone.

interface Deps {
  db: ServiceClient;
  llm: LlmClient;
}
interface Who {
  tenantId: string;
  userId: string;
}

const nameFor = (things: readonly ThingFacts[]) => businessNameOf(things) ?? "the business";

/** How they write and in what language, for the style only (never facts). */
function voiceFor(things: readonly ThingFacts[]): DayVoice | null {
  const v = things.map((t) => t.found).find((f) => f.style);
  if (!v?.style) return null;
  return { label: v.tone ?? "", tone: v.style, language: v.language ?? "" };
}
/** The writer takes no language rather than an empty one: then it's the facts' own. */
const forWriter = (v: DayVoice | null) => (v?.language ? v : null);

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
  const ask = () =>
    planDay(
      { llm },
      {
        tenantId,
        businessName: nameFor(read),
        facts: facts.map((f) => ({ title: f.title, content: f.content })),
        hasWorkPhoto: !!photo,
        voice: forWriter(voiceFor(read)),
      },
    );
  let plan = await ask();
  // Every question leaned on something that isn't in the facts: once more, never a blank day.
  if (!plan.questions.length) plan = await ask();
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
    details: {
      version: DAY_PROMPT_VERSION,
      lines: lines.length,
      facts: facts.length,
      photo: !!photo,
    },
  });
  return { ok: true };
}

export type Answer =
  | { reply: string; needsOwner: false; checkFirst: boolean; held: boolean }
  | { reply: null; needsOwner: true; checkFirst: false; held: false };
const NEEDS_OWNER: Answer = { reply: null, needsOwner: true, checkFirst: false, held: false };

/**
 * One customer question, answered by the real reply engine from these facts only. Anything the
 * facts don't cover, and any price or currency they don't have, is the owner's to answer. When the
 * engine wants the owner to look first but did answer from a fact, the answer still shows, marked
 * `checkFirst`. `held`: the words were ours leaking, so the owner-check line stands in.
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
  const voice = voiceFor(input.things);
  const draft = await generateDraft(deps, {
    tenantId: input.tenantId,
    businessName: nameFor(input.things),
    kind: input.channel === "comment" ? "comment" : "dm",
    category: "faq",
    text: input.question,
    facts: facts.map((f) => ({ id: f.id, title: f.title, content: f.content, similarity: 1 })),
    voice: voice ? { tone: voice.tone, examples: [] } : null,
    signal: () => AbortSignal.timeout(30_000),
    ...(input.history?.length ? { history: input.history } : {}),
  });
  const reply = draft.result.reply.trim();
  const sources = facts.map((f) => `${f.title} ${f.content}`);
  if (/business\s+info/i.test(reply)) {
    return { reply: CHECK_WITH_OWNER, needsOwner: false, checkFirst: true, held: true };
  }
  if (
    !reply ||
    draft.issues.length ||
    inventedNumbers(reply, sources).length ||
    addedCurrency(reply, sources)
  ) {
    return NEEDS_OWNER;
  }
  if (!draft.needsHuman) return { reply, needsOwner: false, checkFirst: false, held: false };
  // "Let me check" isn't an answer; one that says something from the facts is.
  return facts.some((f) => factUsed(reply, f))
    ? { reply, needsOwner: false, checkFirst: true, held: false }
    : NEEDS_OWNER;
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
  const stuck = line.state === "writing" && now.getTime() - Date.parse(line.updated_at) > STUCK_MS;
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
  const again = line.attempts >= LINE_TRIES ? "failed" : "waiting";
  try {
    const [things, facts] = await Promise.all([
      loadThings(db, tenantId),
      loadDayFacts(db, tenantId),
    ]);
    const read = things.filter((t) => t.state === "read");
    let done: { reply: string | null; needs_owner: boolean; check_first: boolean };
    if (line.channel === "post") {
      const result = await writeDayPost(
        { llm },
        {
          tenantId,
          businessName: nameFor(read),
          facts: facts.map((f) => ({ title: f.title, content: f.content })),
          idea: line.question,
          voice: forWriter(voiceFor(read)),
        },
      );
      const sources = [line.question, ...facts.map((f) => f.content)];
      const refused = !result.ok
        ? result.reason
        : addedCurrency(result.text, sources)
          ? "currency"
          : null;
      await writeAudit(db, {
        tenantId,
        action: "first_post_written",
        actor: who.userId,
        details: {
          version: DAY_PROMPT_VERSION,
          from: "day",
          photo: !!line.photo_path,
          facts: facts.length,
          ...(refused ? { refused } : {}),
        },
      });
      if (!result.ok || refused) {
        // Tried once more, then the day goes without a post.
        await db.from("day_lines").update({ state: again }).eq("id", line.id);
        return;
      }
      done = { reply: result.text, needs_owner: false, check_first: false };
    } else {
      const a = await answerFrom(deps, {
        tenantId,
        channel: line.channel,
        question: line.question,
        facts,
        things: read,
      });
      done = { reply: a.reply, needs_owner: a.needsOwner, check_first: a.checkFirst };
    }
    const { error } = await db
      .from("day_lines")
      .update({ ...done, state: "ready" })
      .eq("id", line.id);
    if (error) throw new Error(`day: saving a line failed: ${error.message}`);
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId, dayLineId: line.id, step: "day_line" } });
    await db.from("day_lines").update({ state: again }).eq("id", line.id);
  }
}
