"use server";

import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { afterFactsChanged, factsBefore } from "@/features/automations/server";
import { redraftAfterAnswerChange } from "@/features/catch-up";
import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import { markFactChecked } from "@/lib/facts";
import { getLlmClientOrNull } from "@/lib/llm";
import { createServerSupabase } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { embedEntry } from "./embeddings";
import { BLANK, hasBlanks } from "./gap-helper";
import { KB_CONTENT_MAX, KB_TITLE_MAX } from "./limits";
import {
  deletedTopicSchema,
  RESTORE_WINDOW_MS,
  toDeletedTopic,
  type DeletedTopic,
} from "./undo-delete";

export interface KbFormState {
  error?: string;
  saved?: boolean;
  /** Changes on each successful create, so the form can clear itself. */
  savedAt?: number;
}

const entrySchema = z.object({
  title: z.string().trim().min(1, "Add a title").max(KB_TITLE_MAX),
  content: z
    .string()
    .trim()
    .min(1, "Add the details")
    .max(KB_CONTENT_MAX)
    // A suggested topic (T33) has blanks for the owner's facts: they're filled in before saving.
    .refine((c) => !hasBlanks(c), `Fill in each ${BLANK} with your own details first.`),
});
/** Saving a suggested topic (T33) accepts the suggestion. */
const createSchema = entrySchema.extend({ suggestionId: z.uuid().optional() });
const idSchema = z.object({ id: z.uuid() });

/**
 * First connect (20 Nov): pulled drafts still waiting for approval that this answer could change
 * are written again (bounded; after the response, so saving stays fast).
 */
function redraftLater(tenantId: string, kbEntryId: string | null, actor: string) {
  after(async () => {
    try {
      await redraftAfterAnswerChange(getServiceClient(), { tenantId, kbEntryId, actor });
    } catch (error) {
      Sentry.captureException(error, { extra: { tenantId, kbEntryId } });
    }
  });
}

/** Embeds after the response is sent; if it fails or isn't configured, the job sweep retries. */
function embedLater(entryId: string) {
  after(async () => {
    const llm = getLlmClientOrNull();
    if (!llm) return;
    try {
      await embedEntry({ db: getServiceClient(), llm }, entryId);
    } catch (error) {
      Sentry.captureException(error, { extra: { kbEntryId: entryId } });
    }
  });
}

export async function createKbEntry(_prev: KbFormState, formData: FormData): Promise<KbFormState> {
  const parsed = createSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { suggestionId, ...entry } = parsed.data;
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  // Teach redesign part 3 (decision 13): automations that send a fact follow it.
  const facts = await factsBefore(getServiceClient(), tenant.id);

  // Through RLS: owners may insert title/content for their own tenant.
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("kb_entries")
    .insert({ tenant_id: tenant.id, ...entry })
    .select("id")
    .single();
  if (error) return { error: "Couldn't save. Please try again." };

  await writeAudit(getServiceClient(), {
    tenantId: tenant.id,
    action: "kb_entry_created",
    actor: tenant.userId,
    details: { kbEntryId: data.id },
  });
  if (suggestionId) {
    const { data: accepted } = await getServiceClient()
      .from("kb_suggestions")
      .update({ status: "accepted", decided_at: new Date().toISOString(), kb_entry_id: data.id })
      .eq("id", suggestionId)
      .eq("tenant_id", tenant.id)
      .eq("status", "pending")
      .select("id");
    if (accepted?.length) {
      await writeAudit(getServiceClient(), {
        tenantId: tenant.id,
        action: "kb_suggestion_accepted",
        actor: tenant.userId,
        details: { suggestionId, kbEntryId: data.id },
      });
    }
  }
  embedLater(data.id);
  redraftLater(tenant.id, null, tenant.userId);
  await afterFactsChanged(getServiceClient(), tenant, facts);
  revalidatePath("/teach/business-info");
  revalidatePath("/teach");
  // Open the new topic in the editor (design v2: one topic at a time).
  redirect(`/teach/business-info?topic=${data.id}`);
}

export interface AnswerState {
  error?: string;
  /** The question just answered, so the list can move on. */
  saved?: string;
  savedAt?: number;
}

const answerSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  answer: z
    .string()
    .trim()
    .min(1, "Write a short answer first.")
    .max(KB_CONTENT_MAX, "Keep it shorter."),
});

/**
 * Teach Waggle (T73): a customer's question the answers don't cover, answered in place. It
 * becomes an answer titled with the question, so Waggle can use it next time.
 */
export async function answerQuestionAction(
  _prev: AnswerState,
  formData: FormData,
): Promise<AnswerState> {
  const parsed = answerSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const question = parsed.data.question.replace(/\s+/g, " ");
  const title =
    question.length > KB_TITLE_MAX ? `${question.slice(0, KB_TITLE_MAX - 1).trimEnd()}…` : question;
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("kb_entries")
    .insert({ tenant_id: tenant.id, title, content: parsed.data.answer })
    .select("id")
    .single();
  if (error) return { error: "Couldn't save. Please try again." };
  await writeAudit(getServiceClient(), {
    tenantId: tenant.id,
    action: "kb_entry_created",
    actor: tenant.userId,
    details: { kbEntryId: data.id, from: "teach_question" },
  });
  embedLater(data.id);
  redraftLater(tenant.id, null, tenant.userId);
  revalidatePath("/teach");
  revalidatePath("/teach/business-info");
  return { saved: parsed.data.question, savedAt: Date.now() };
}

/**
 * First-time setup (T73b): the owner's answers to the questions their kind of business gets most,
 * saved as answers titled with the question. One already there with the same title is left alone,
 * so going back through setup never doubles them. Returns how many were saved.
 */
export async function addStarterAnswers(
  pairs: { question: string; answer: string }[],
): Promise<{ saved: number } | { error: string }> {
  const parsed = z.array(answerSchema).max(10).safeParse(pairs);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const supabase = await createServerSupabase();
  const { data: existing } = await supabase
    .from("kb_entries")
    .select("title")
    .eq("tenant_id", tenant.id);
  const have = new Set((existing ?? []).map((e) => e.title.trim().toLowerCase()));
  let saved = 0;
  for (const p of parsed.data) {
    const title = p.question.slice(0, KB_TITLE_MAX);
    if (have.has(title.toLowerCase())) continue;
    const { data, error } = await supabase
      .from("kb_entries")
      .insert({ tenant_id: tenant.id, title, content: p.answer })
      .select("id")
      .single();
    if (error) return { error: "Couldn't save. Please try again." };
    await writeAudit(getServiceClient(), {
      tenantId: tenant.id,
      action: "kb_entry_created",
      actor: tenant.userId,
      details: { kbEntryId: data.id, from: "setup" },
    });
    embedLater(data.id);
    have.add(title.toLowerCase());
    saved += 1;
  }
  if (saved > 0) redraftLater(tenant.id, null, tenant.userId);
  revalidatePath("/teach");
  revalidatePath("/teach/business-info");
  return { saved };
}

/**
 * "Add an answer" under a practice try (approved 17 Nov): one answer, made searchable before this
 * returns so the same message can be tried again right away (a new answer is otherwise embedded
 * after the response). A question already in Business info is refused in place.
 */
export async function addAnswerNow(
  pair: {
    question: string;
    answer: string;
  },
  /**
   * "append": an answer with the same question gets this added to it (the catch-up chat's
   * "add a bit more", 2 Dec) instead of the duplicate-question error the Lab shows.
   */
  opts: { sameQuestion?: "refuse" | "append" } = {},
): Promise<{ id: string; title: string } | { error: string }> {
  const parsed = answerSchema.safeParse(pair);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const supabase = await createServerSupabase();
  const title = parsed.data.question.slice(0, KB_TITLE_MAX);
  const { data: same } = await supabase
    .from("kb_entries")
    .select("id, content")
    .eq("tenant_id", tenant.id)
    .ilike(
      "title",
      title.replace(/[\\%_]/g, (c) => `\\${c}`),
    )
    .limit(1);
  if (same?.length && opts.sameQuestion === "append") {
    const entry = same[0]!;
    const added = parsed.data.answer.trim();
    const content = entry.content.includes(added)
      ? entry.content
      : `${entry.content.trim()}\n${added}`.slice(0, KB_CONTENT_MAX);
    const { error } = await supabase
      .from("kb_entries")
      .update({ content })
      .eq("id", entry.id)
      .eq("tenant_id", tenant.id);
    if (error) return { error: "Couldn't save. Please try again." };
    await writeAudit(getServiceClient(), {
      tenantId: tenant.id,
      action: "kb_entry_updated",
      actor: tenant.userId,
      details: { kbEntryId: entry.id, from: "catch_up_chat" },
    });
    const llm = getLlmClientOrNull();
    try {
      // Searchable before this returns, so the reply right after uses it.
      if (llm) await embedEntry({ db: getServiceClient(), llm }, entry.id);
    } catch (e) {
      Sentry.captureException(e, { extra: { kbEntryId: entry.id } });
    }
    redraftLater(tenant.id, entry.id, tenant.userId);
    revalidatePath("/teach/business-info");
    return { id: entry.id, title };
  }
  if (same?.length) {
    return { error: "There's already an answer with this question. Change the question a little." };
  }
  const { data, error } = await supabase
    .from("kb_entries")
    .insert({ tenant_id: tenant.id, title, content: parsed.data.answer })
    .select("id")
    .single();
  if (error) return { error: "Couldn't save. Please try again." };
  await writeAudit(getServiceClient(), {
    tenantId: tenant.id,
    action: "kb_entry_created",
    actor: tenant.userId,
    details: { kbEntryId: data.id, from: "practice" },
  });
  const llm = getLlmClientOrNull();
  try {
    if (llm) await embedEntry({ db: getServiceClient(), llm }, data.id);
  } catch (e) {
    // The sweep embeds it later; the try again just won't find it yet.
    Sentry.captureException(e, { extra: { kbEntryId: data.id } });
  }
  redraftLater(tenant.id, null, tenant.userId);
  revalidatePath("/teach");
  revalidatePath("/teach/business-info");
  return { id: data.id, title };
}

export async function updateKbEntry(_prev: KbFormState, formData: FormData): Promise<KbFormState> {
  const parsed = entrySchema.merge(idSchema).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { id, title, content } = parsed.data;
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const facts = await factsBefore(getServiceClient(), tenant.id);

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("kb_entries")
    .update({ title, content })
    .eq("id", id)
    .eq("tenant_id", tenant.id)
    .select("id, embedding");
  if (error || !data?.length) return { error: "Couldn't save. Please try again." };

  await writeAudit(getServiceClient(), {
    tenantId: tenant.id,
    action: "kb_entry_updated",
    actor: tenant.userId,
    details: { kbEntryId: id },
  });
  // Decision 7: saving a topic Waggle found on the account is the owner checking it.
  await markFactChecked(getServiceClient(), {
    tenantId: tenant.id,
    kbEntryId: id,
    userId: tenant.userId,
    via: "edited",
  });
  // Unchanged text keeps its embedding; changed text was cleared by the T1 trigger.
  if (data[0].embedding === null) embedLater(id);
  redraftLater(tenant.id, id, tenant.userId);
  await afterFactsChanged(getServiceClient(), tenant, facts);
  revalidatePath("/teach/business-info");
  revalidatePath("/teach");
  return { saved: true };
}

/**
 * Delete topic (HIG board, approved 8 Dec): deleted at once, no "Are you sure?". The whole topic
 * comes back so the list can offer Undo in its place for a few seconds (`restoreKbEntry`).
 */
export async function deleteKbEntry(
  id: string,
): Promise<{ deleted: DeletedTopic | null } | { error: string }> {
  const parsed = idSchema.safeParse({ id });
  if (!parsed.success) return { error: "Couldn't save. Please try again." };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const facts = await factsBefore(getServiceClient(), tenant.id);
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("kb_entries")
    .delete()
    .eq("id", parsed.data.id)
    .eq("tenant_id", tenant.id)
    .select(
      "id, title, content, created_at, needs_check, found_kind, found_source, found_catch_up_id, found_url, checked_at, checked_by",
    );
  if (error) return { error: "Couldn't save. Please try again." };
  const row = data?.[0];
  revalidatePath("/teach/business-info");
  revalidatePath("/teach");
  // Already gone (another tab): nothing to undo, the list just shows without it.
  if (!row) return { deleted: null };
  await writeAudit(getServiceClient(), {
    tenantId: tenant.id,
    action: "kb_entry_deleted",
    actor: tenant.userId,
    // The topic itself, so Undo restores the server's copy, never what the browser sends.
    details: { kbEntryId: row.id, topic: toDeletedTopic(row) },
  });
  redraftLater(tenant.id, row.id, tenant.userId);
  await afterFactsChanged(getServiceClient(), tenant, facts);
  return { deleted: toDeletedTopic(row) };
}

/**
 * Undo after Delete topic: the same topic back, with its id, place in the list and checked state.
 * Only a topic this person deleted in this brand in the last few minutes (the audit row says so);
 * written with the service role after the role check, since owners may only insert a title and
 * text. Audited `kb_entry_restored`. A topic already back is fine (a second tap).
 */
export async function restoreKbEntry(id: string): Promise<{ restored: true } | { error: string }> {
  const parsedId = idSchema.safeParse({ id });
  if (!parsedId.success) return { error: "Couldn't save. Please try again." };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const db = getServiceClient();
  const { data: deletedRows } = await db
    .from("audit_log")
    .select("details")
    .eq("tenant_id", tenant.id)
    .eq("action", "kb_entry_deleted")
    .eq("actor", tenant.userId)
    .eq("details->>kbEntryId", parsedId.data.id)
    .gte("created_at", new Date(Date.now() - RESTORE_WINDOW_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(1);
  const saved = deletedTopicSchema.safeParse(
    (deletedRows?.[0]?.details as { topic?: unknown } | null | undefined)?.topic,
  );
  if (!saved.success || saved.data.id !== parsedId.data.id) {
    return { error: "Couldn't save. Please try again." };
  }
  const t = saved.data;
  const facts = await factsBefore(db, tenant.id);
  const { error } = await db.from("kb_entries").insert({
    id: t.id,
    tenant_id: tenant.id,
    title: t.title,
    content: t.content,
    created_at: t.createdAt,
    needs_check: t.needsCheck,
    found_kind: t.foundKind,
    found_source: t.foundSource,
    found_catch_up_id: t.foundCatchUpId,
    found_url: t.foundUrl ?? null,
    checked_at: t.checkedAt,
    checked_by: t.checkedBy,
  });
  // 23505: it's already back (Undo tapped twice).
  if (error && error.code !== "23505") {
    Sentry.captureException(error, { extra: { kbEntryId: t.id } });
    return { error: "Couldn't save. Please try again." };
  }
  if (!error) {
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "kb_entry_restored",
      actor: tenant.userId,
      details: { kbEntryId: t.id, from: "undo" },
    });
    embedLater(t.id);
    redraftLater(tenant.id, t.id, tenant.userId);
    await afterFactsChanged(db, tenant, facts);
  }
  revalidatePath("/teach/business-info");
  revalidatePath("/teach");
  return { restored: true };
}

/**
 * Walter's flow (decision 7): the owner says a fact Waggle found on their account is right
 * ("Mark as checked" in Business info). From then on auto-reply may use it. Audited
 * `found_fact_checked` (via check_button); the service role writes it after the role check,
 * since owners can only write a topic's title and text.
 */
export async function checkFoundFact(formData: FormData): Promise<void> {
  const parsed = idSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return;
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return;
  const facts = await factsBefore(getServiceClient(), tenant.id);
  await markFactChecked(getServiceClient(), {
    tenantId: tenant.id,
    kbEntryId: parsed.data.id,
    userId: tenant.userId,
    via: "check_button",
  });
  await afterFactsChanged(getServiceClient(), tenant, facts);
  revalidatePath("/teach/business-info");
  revalidatePath("/teach");
}
