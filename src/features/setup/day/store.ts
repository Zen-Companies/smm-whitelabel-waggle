import "server-only";
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { getPracticeLlmClientOrNull, loadTenantAiSpend, type LlmClient } from "@/lib/llm";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  businessNameOf,
  conflictsOf,
  findingsOf,
  type DaySnapshot,
  type FactRow,
  type FoundWords,
  type LineView,
  type ThingFacts,
  type ThingKind,
  type ThingState,
} from "./day";
import { photoLinks } from "./files";
import { businessKindOf, READ_KINDS } from "./place";

// Your day with Waggle (approved 17 Dec): reading what's saved. Service role, after the caller
// checked the role.

/**
 * The day's AI client (calls recorded as `practice`), or null when there's none, when the business
 * has reached its monthly AI cap, or when the cap can't be checked.
 */
export async function dayLlm(db: ServiceClient, tenantId: string): Promise<LlmClient | null> {
  const llm = getPracticeLlmClientOrNull();
  if (!llm) return null;
  try {
    const spend = await loadTenantAiSpend(db, tenantId, new Date());
    return spend.level === "reached" ? null : llm;
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId, step: "day_cap" } });
    return null;
  }
}

/** How much this login did of a step in the last while (journey_steps, which × can't undo). */
export async function countSteps(
  db: ServiceClient,
  input: { userId: string; step: string; ms: number; now?: Date },
): Promise<number> {
  const since = new Date((input.now ?? new Date()).getTime() - input.ms).toISOString();
  const { data, error } = await db
    .from("journey_steps")
    .select("details")
    .eq("user_id", input.userId)
    .eq("step", input.step)
    .gte("at", since)
    .limit(500);
  if (error) throw new Error(`day: counting steps failed: ${error.message}`);
  return (data ?? []).reduce((n, r) => {
    const items = (r.details as { items?: unknown } | null)?.items;
    return n + (typeof items === "number" ? items : 1);
  }, 0);
}

const foundSchema = z.object({
  name: z.string().nullish().catch(null),
  place: z.string().nullish().catch(null),
  tone: z.string().nullish().catch(null),
  style: z.string().max(400).nullish().catch(null),
  // It goes into a prompt as a word: a language's name and nothing else.
  language: z
    .string()
    .regex(/^[\p{L}][\p{L} ()-]{1,39}$/u)
    .nullish()
    .catch(null),
  kind: z.enum(READ_KINDS).nullish().catch(null),
  priced: z.string().nullish().catch(null),
  why: z.literal("old").nullish().catch(null),
});
export const foundOf = (json: unknown): FoundWords => {
  const r = foundSchema.safeParse(json);
  return r.success ? r.data : {};
};

export interface ThingRow extends ThingFacts {
  state: ThingState;
  items: number;
  paths: string[];
  workPaths: string[];
}

export async function loadThings(db: ServiceClient, tenantId: string): Promise<ThingRow[]> {
  const { data, error } = await db
    .from("day_things")
    .select("id, kind, label, state, items, paths, work_paths, found")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(`day: things lookup failed: ${error.message}`);
  return (data ?? []).map((t) => ({
    id: t.id,
    kind: t.kind as ThingKind,
    label: t.label,
    state: t.state as ThingState,
    items: t.items,
    paths: t.paths,
    workPaths: t.work_paths,
    found: foundOf(t.found),
  }));
}

/** Whether the owner has shown Waggle anything here yet. */
export async function hasDayThings(db: ServiceClient, tenantId: string): Promise<boolean> {
  const { data, error } = await db
    .from("day_things")
    .select("id")
    .eq("tenant_id", tenantId)
    .limit(1);
  if (error) throw new Error(`day: things lookup failed: ${error.message}`);
  return data.length > 0;
}

/**
 * What Waggle may answer from: the facts of the things shown, and what the owner has told or
 * checked themselves. Never a fact somebody still has to check from elsewhere.
 */
export async function loadDayFacts(db: ServiceClient, tenantId: string): Promise<FactRow[]> {
  const { data, error } = await db
    .from("kb_entries")
    .select("id, title, content, found_kind, day_thing_id, needs_check")
    .eq("tenant_id", tenantId)
    .or("day_thing_id.not.is.null,needs_check.eq.false")
    .order("created_at", { ascending: true })
    .limit(150);
  if (error) throw new Error(`day: facts lookup failed: ${error.message}`);
  return (data ?? []).map((f) => ({
    id: f.id,
    title: f.title,
    content: f.content,
    kind: f.found_kind,
    thingId: f.day_thing_id,
  }));
}

export interface LineRow {
  id: string;
  slot: LineView["slot"];
  channel: LineView["channel"];
  question: string;
  reply: string | null;
  state: LineView["state"];
  attempts: number;
  needs_owner: boolean;
  check_first: boolean;
  kb_entry_id: string | null;
  sent_at: string | null;
  approved_at: string | null;
  photo_path: string | null;
  updated_at: string;
}
export const LINE_COLUMNS =
  "id, slot, channel, question, reply, state, attempts, needs_owner, check_first, kb_entry_id, sent_at, approved_at, photo_path, updated_at";

export async function loadLine(
  db: ServiceClient,
  tenantId: string,
  lineId: string,
): Promise<LineRow | null> {
  const { data } = await db
    .from("day_lines")
    .select(LINE_COLUMNS)
    .eq("tenant_id", tenantId)
    .eq("id", lineId)
    .maybeSingle();
  return data as LineRow | null;
}

const ORDER = ["morning", "midday", "afternoon", "evening", "night"];

/** Everything the screens show: coming back opens the same things and the same day. */
export async function loadSnapshot(db: ServiceClient, tenantId: string): Promise<DaySnapshot> {
  const [things, facts, { data: day }, { data: rows }] = await Promise.all([
    loadThings(db, tenantId),
    loadDayFacts(db, tenantId),
    db.from("day_previews").select("weekday, stale").eq("tenant_id", tenantId).maybeSingle(),
    db.from("day_lines").select(LINE_COLUMNS).eq("tenant_id", tenantId),
  ]);
  const lines = ((rows ?? []) as LineRow[]).sort(
    (a, b) => ORDER.indexOf(a.slot) - ORDER.indexOf(b.slot),
  );
  const links = await photoLinks(db, [
    ...new Set([
      ...things.flatMap((t) => t.workPaths),
      ...lines.flatMap((l) => (l.photo_path ? [l.photo_path] : [])),
    ]),
  ]);
  const shown = things.filter((t) => t.state === "read");
  const fromThings = facts.filter((f) => f.thingId);
  return {
    things: things.map((t) => ({
      id: t.id,
      kind: t.kind,
      label: t.label,
      state: t.state,
      items: t.items,
      thumbs: t.workPaths.flatMap((p) => links.get(p) ?? []),
      old: t.state === "failed" && t.found.why === "old",
    })),
    findings: findingsOf(shown, fromThings),
    conflicts: conflictsOf(shown, fromThings),
    name: businessNameOf(shown),
    kind: businessKindOf(shown),
    day: day
      ? {
          weekday: day.weekday,
          stale: day.stale,
          lines: lines.map((l) => ({
            id: l.id,
            slot: l.slot,
            channel: l.channel,
            question: l.question,
            reply: l.reply,
            state: l.state,
            needsOwner: l.needs_owner,
            checkFirst: l.check_first,
            told: facts.find((f) => f.id === l.kb_entry_id)?.content ?? null,
            sent: !!l.sent_at,
            approved: !!l.approved_at,
            photo: (l.photo_path && links.get(l.photo_path)) || null,
          })),
        }
      : null,
  };
}

/** Something changed since the day was written: "Show me my day" writes it again. */
export async function markStale(db: ServiceClient, tenantId: string): Promise<void> {
  const { error } = await db.from("day_previews").update({ stale: true }).eq("tenant_id", tenantId);
  if (error) throw new Error(`day: marking the day failed: ${error.message}`);
}

/**
 * Screen 8's card: the approved post while it's still to be posted. Null otherwise, and never a
 * broken page: a failed lookup only leaves the card out.
 */
export async function loadDayPost(
  db: ServiceClient,
  tenantId: string,
): Promise<{ text: string; idea: string; photo: string | null; things: number } | null> {
  try {
    const { data } = await db.from("tenants").select("first_post_id").eq("id", tenantId).single();
    if (!data || data.first_post_id) return null;
    const post = await loadApprovedPost(db, tenantId);
    return post && { text: post.text, idea: post.idea, photo: post.photo, things: post.things };
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId, step: "day_post" } });
    return null;
  }
}

/** The post they approved, for after connecting (screen 8). Null: none, or not approved. */
export async function loadApprovedPost(
  db: ServiceClient,
  tenantId: string,
): Promise<{
  text: string;
  idea: string;
  photoPath: string | null;
  photo: string | null;
  things: number;
} | null> {
  const { data } = await db
    .from("day_lines")
    .select("question, reply, photo_path")
    .eq("tenant_id", tenantId)
    .eq("channel", "post")
    .not("approved_at", "is", null)
    .maybeSingle();
  if (!data?.reply) return null;
  const [links, things] = await Promise.all([
    photoLinks(db, data.photo_path ? [data.photo_path] : []),
    loadThings(db, tenantId),
  ]);
  return {
    text: data.reply,
    idea: data.question,
    photoPath: data.photo_path,
    photo: (data.photo_path && links.get(data.photo_path)) || null,
    things: things.filter((t) => t.state === "read").reduce((n, t) => n + t.items, 0),
  };
}
