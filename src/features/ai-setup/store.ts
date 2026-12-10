import { loadCatchUpProgress, loadTopQuestions } from "@/features/catch-up";
import { writeAudit } from "@/lib/audit";
import type { Json } from "@/lib/supabase/database.types";
import type { ServiceClient } from "@/lib/supabase/service";
import { examplesOf, type VoiceProfile } from "@/lib/voice/profile";
import { realQuestions, type RealQuestion } from "./anonymise";
import {
  FIELD_KB_TITLE,
  FIELD_LABEL,
  isBusinessField,
  OFFER_TITLE,
  offerLine,
  PRICES_TITLE,
  type AnswerPair,
  type BusinessField,
  type BusinessInfo,
  type SetupItem,
} from "./model";
import type { ParsedSetup } from "./paste";
import { canConfirm } from "./review";
import { aiSetupIsOpen, mergeLines, type SetupRow } from "./rules";
import {
  liveView,
  setupStatus,
  type LiveView,
  type ReadState,
  type SetupStatus,
  type StatusFacts,
} from "./status";

// "To check" items written by the owner's AI (MCP tools) or a paste, the live page's numbers, and
// confirming them into business info and the voice profile. Service role only: the callers check
// the person first (MCP: resolveBrand with brand.settings; the app: getTenantFor("brand.settings")).
// Audit rows carry ids and counts, never the text (rule 10).

export interface Writer {
  tenantId: string;
  /** The signed-in person (the owner whose AI is writing). */
  actor: string;
  source: "assistant" | "paste";
  /** The AI assistant ("Claude"), for assistant writes. */
  clientName: string | null;
  /** MCP: who made the change ({ mcpClientId, clientName }). */
  via?: Record<string, string>;
}

const like = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

type ItemRow = {
  id: string;
  kind: string;
  field: string | null;
  title: string;
  content: string;
  price: string | null;
  examples: Json | null;
  source: string;
  client_name: string | null;
  created_at: string;
};

const ITEM_COLUMNS =
  "id, kind, field, title, content, price, examples, source, client_name, created_at";

function toItem(r: ItemRow): SetupItem {
  return {
    id: r.id,
    kind: r.kind as SetupItem["kind"],
    field: isBusinessField(r.field) ? r.field : null,
    title: r.title,
    content: r.content,
    price: r.price,
    examples: r.kind === "voice" ? examplesOf(r.examples) : null,
    source: r.source === "paste" ? "paste" : "assistant",
    clientName: r.client_name,
    createdAt: r.created_at,
  };
}

/** The items still waiting for the owner, newest first. */
export async function loadToCheck(db: ServiceClient, tenantId: string): Promise<SetupItem[]> {
  const { data, error } = await db
    .from("setup_items")
    .select(ITEM_COLUMNS)
    .eq("tenant_id", tenantId)
    .eq("status", "to_check")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(`setup items lookup failed: ${error.message}`);
  return (data ?? []).map(toItem);
}

// ---------- AI setup open or not ----------

async function setupRow(db: ServiceClient, tenantId: string): Promise<SetupRow | null> {
  const { data, error } = await db
    .from("tenants")
    .select("teach_way, setup_done_at, ai_setup_reviewed_at")
    .eq("id", tenantId)
    .maybeSingle();
  if (error) throw new Error(`setup lookup failed: ${error.message}`);
  return data;
}

export async function aiSetupOpen(db: ServiceClient, tenantId: string): Promise<boolean> {
  return aiSetupIsOpen(await setupRow(db, tenantId));
}

/**
 * The AI staged something: the brand's AI setup is open (again) until the owner's next review, so
 * add_answer and update_answer wait to be checked too (staging QA, 10 Dec: before, only a brand
 * with no way chosen and setup not done opened it, so a finished or reviewed brand's answers went
 * live unchecked in the middle of "Set up my Waggle").
 */
async function markAiWay(db: ServiceClient, tenantId: string, now = new Date()) {
  const row = await setupRow(db, tenantId);
  if (aiSetupIsOpen(row)) return;
  const { error } = await db
    .from("tenants")
    .update({
      teach_way: "ai",
      ai_setup_started_at: now.toISOString(),
      ai_setup_reviewed_at: null,
    })
    .eq("id", tenantId);
  if (error) throw new Error(`opening the AI setup failed: ${error.message}`);
}

// ---------- writing "to check" items ----------

/** Items waiting for the owner at most (staging QA, 10 Dec): the review shows 200. */
export const SETUP_ITEMS_MAX = 200;

/** Thrown when SETUP_ITEMS_MAX items already wait: the owner reviews before more are added. */
export class SetupItemsFullError extends Error {
  constructor() {
    super(
      `${SETUP_ITEMS_MAX} items are already waiting for the owner's check. Ask them to review them at review_url before adding more.`,
    );
    this.name = "SetupItemsFullError";
  }
}

async function upsertItem(
  db: ServiceClient,
  w: Writer,
  match: { kind: SetupItem["kind"]; field?: BusinessField; title?: string },
  values: { title: string; content: string; price?: string | null; examples?: Json },
): Promise<string> {
  let q = db
    .from("setup_items")
    .select("id")
    .eq("tenant_id", w.tenantId)
    .eq("status", "to_check")
    .eq("kind", match.kind);
  if (match.field) q = q.eq("field", match.field);
  if (match.title) q = q.ilike("title", like(match.title));
  const { data: existing, error: e1 } = await q.limit(1).maybeSingle();
  if (e1) throw new Error(`setup item lookup failed: ${e1.message}`);
  const now = new Date().toISOString();
  if (existing) {
    // Written again: a new item replaces the one waiting (staging QA, 10 Dec). Never the same id
    // with new words, or a review screen opened before could confirm (and tick prices of) what
    // the owner never saw; with a new id, Looks right on the old screen says it changed.
    const { error } = await db
      .from("setup_items")
      .update({ status: "discarded", updated_at: now })
      .eq("id", existing.id)
      .eq("status", "to_check");
    if (error) throw new Error(`setup item update failed: ${error.message}`);
  } else {
    const { count, error: countError } = await db
      .from("setup_items")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", w.tenantId)
      .eq("status", "to_check");
    if (countError) throw new Error(`setup items count failed: ${countError.message}`);
    if ((count ?? 0) >= SETUP_ITEMS_MAX) throw new SetupItemsFullError();
  }
  const { data, error } = await db
    .from("setup_items")
    .insert({
      tenant_id: w.tenantId,
      kind: match.kind,
      field: match.field ?? null,
      ...values,
      source: w.source,
      client_name: w.clientName,
      created_by: w.actor,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`setup item insert failed: ${error?.message}`);
  return data.id;
}

const audit = (db: ServiceClient, w: Writer, details: Record<string, Json>) =>
  writeAudit(db, {
    tenantId: w.tenantId,
    action: "setup_items_saved",
    actor: w.actor,
    details: { ...details, source: w.source, ...(w.via ? { via: w.via } : {}) },
  });

export async function stageBusinessInfo(
  db: ServiceClient,
  w: Writer,
  info: BusinessInfo,
): Promise<{ fields: BusinessField[]; offers: number; prices: number; ids: string[] }> {
  await markAiWay(db, w.tenantId);
  const fields: BusinessField[] = [];
  const ids: string[] = [];
  for (const field of Object.keys(FIELD_LABEL) as BusinessField[]) {
    const value = info[field]?.trim();
    if (!value) continue;
    ids.push(
      await upsertItem(
        db,
        w,
        { kind: "business", field },
        { title: FIELD_LABEL[field], content: value },
      ),
    );
    fields.push(field);
  }
  let prices = 0;
  const offers = info.offers ?? [];
  for (const o of offers) {
    const price = o.price?.trim() || null;
    if (price) prices++;
    ids.push(
      await upsertItem(
        db,
        w,
        { kind: "offer", title: o.item.trim() },
        { title: o.item.trim(), content: "", price },
      ),
    );
  }
  await audit(db, w, { kind: "business", fields, offers: offers.length, prices });
  return { fields, offers: offers.length, prices, ids };
}

export async function stageVoice(
  db: ServiceClient,
  w: Writer,
  voice: { tone: string; examples: { question: string; reply: string }[] },
): Promise<string> {
  await markAiWay(db, w.tenantId);
  const id = await upsertItem(
    db,
    w,
    { kind: "voice" },
    { title: "Your voice", content: voice.tone.trim(), examples: voice.examples as Json },
  );
  await audit(db, w, { kind: "voice", examples: voice.examples.length });
  return id;
}

export async function stageAnswer(db: ServiceClient, w: Writer, a: AnswerPair): Promise<string> {
  const id = await upsertItem(
    db,
    w,
    { kind: "answer", title: a.question.trim() },
    { title: a.question.trim(), content: a.answer.trim() },
  );
  await audit(db, w, { kind: "answer", itemId: id });
  return id;
}

/** A paste read by parsePaste: everything as "to check". */
export async function stagePaste(
  db: ServiceClient,
  w: Writer,
  p: ParsedSetup,
): Promise<{ saved: number }> {
  let saved = 0;
  try {
    if (Object.keys(p.business).length || p.offers.length) {
      const r = await stageBusinessInfo(db, w, { ...p.business, offers: p.offers });
      saved += r.ids.length;
    }
    if (p.voice) {
      await stageVoice(db, w, p.voice);
      saved++;
    }
    for (const a of p.answers) {
      await stageAnswer(db, w, a);
      saved++;
    }
  } catch (error) {
    // Full: what fit is kept for the review (the rest isn't added).
    if (!(error instanceof SetupItemsFullError)) throw error;
  }
  return { saved };
}

// ---------- the owner's review ----------

export async function editItem(
  db: ServiceClient,
  input: {
    tenantId: string;
    actor: string;
    id: string;
    title?: string;
    content?: string;
    price?: string | null;
    examples?: { question: string; reply: string }[];
  },
): Promise<boolean> {
  const patch: {
    title?: string;
    content?: string;
    price?: string | null;
    examples?: Json;
    updated_at: string;
  } = { updated_at: new Date().toISOString() };
  if (input.title !== undefined) patch.title = input.title;
  if (input.content !== undefined) patch.content = input.content;
  if (input.price !== undefined) patch.price = input.price;
  if (input.examples !== undefined) patch.examples = input.examples as Json;
  const { data, error } = await db
    .from("setup_items")
    .update(patch)
    .eq("id", input.id)
    .eq("tenant_id", input.tenantId)
    .eq("status", "to_check")
    .select("id, kind");
  if (error) throw new Error(`setup item edit failed: ${error.message}`);
  if (!data?.length) return false;
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "setup_item_edited",
    actor: input.actor,
    details: { itemId: input.id, kind: data[0].kind },
  });
  return true;
}

export async function discardItem(
  db: ServiceClient,
  input: { tenantId: string; actor: string; id: string },
): Promise<boolean> {
  const { data, error } = await db
    .from("setup_items")
    .update({ status: "discarded", updated_at: new Date().toISOString() })
    .eq("id", input.id)
    .eq("tenant_id", input.tenantId)
    .eq("status", "to_check")
    .select("id, kind");
  if (error) throw new Error(`setup item discard failed: ${error.message}`);
  if (!data?.length) return false;
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "setup_item_removed",
    actor: input.actor,
    details: { itemId: input.id, kind: data[0].kind },
  });
  return true;
}

/** Saves a business info answer under a title: the one with that title is changed, else added. */
async function upsertKb(
  db: ServiceClient,
  input: { tenantId: string; actor: string; title: string; content: string; now: string },
): Promise<string> {
  const { data: same, error: e1 } = await db
    .from("kb_entries")
    .select("id, content")
    .eq("tenant_id", input.tenantId)
    .ilike("title", like(input.title))
    .limit(1)
    .maybeSingle();
  if (e1) throw new Error(`kb lookup failed: ${e1.message}`);
  const via = { setup: "ai_setup" };
  if (same) {
    // The owner checked it: a found fact with the same title counts as checked too.
    const { error } = await db
      .from("kb_entries")
      .update({
        content: input.content,
        needs_check: false,
        checked_at: input.now,
        checked_by: input.actor,
      })
      .eq("id", same.id)
      .eq("tenant_id", input.tenantId);
    if (error) throw new Error(`kb update failed: ${error.message}`);
    await writeAudit(db, {
      tenantId: input.tenantId,
      action: "kb_entry_updated",
      actor: input.actor,
      details: { kbEntryId: same.id, via },
    });
    return same.id;
  }
  const { data, error } = await db
    .from("kb_entries")
    .insert({ tenant_id: input.tenantId, title: input.title, content: input.content })
    .select("id")
    .single();
  if (error || !data) throw new Error(`kb insert failed: ${error?.message}`);
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "kb_entry_created",
    actor: input.actor,
    details: { kbEntryId: data.id, via },
  });
  return data.id;
}

export type ConfirmResult =
  | {
      ok: true;
      confirmed: number;
      /** What the AI said the business is ("café"): the caller sets the business kind. */
      type: string | null;
      kbEntryIds: string[];
    }
  | { ok: false; error: "nothing" | "prices" | "changed"; unticked?: string[] };

/**
 * "Looks right": every item still to check moves into business info (answers, hours, address,
 * area, contact, prices and offers), the business name, and the voice profile. Each price must be
 * in `pricesTicked` (checked again here, not only on the screen). Only `itemIds` (what the screen
 * showed) are confirmed: anything the AI wrote since stays to check.
 */
export async function confirmItems(
  db: ServiceClient,
  input: {
    tenantId: string;
    actor: string;
    itemIds: readonly string[];
    pricesTicked: readonly string[];
    now?: Date;
  },
): Promise<ConfirmResult> {
  const now = (input.now ?? new Date()).toISOString();
  const shown = new Set(input.itemIds);
  const items = (await loadToCheck(db, input.tenantId)).filter((i) => shown.has(i.id));
  if (items.length !== shown.size) return { ok: false, error: "changed" };
  const check = canConfirm(items, input.pricesTicked);
  if (!check.ok) return { ok: false, error: check.reason, unticked: check.unticked };

  // Claimed first (staging QA, 10 Dec): a second Looks right at the same time finds them taken
  // and says it changed, instead of saving everything twice. Put back if anything fails.
  const ids = items.map((i) => i.id);
  const { data: claimed, error: claimError } = await db
    .from("setup_items")
    .update({ status: "confirmed", confirmed_at: now, confirmed_by: input.actor, updated_at: now })
    .eq("tenant_id", input.tenantId)
    .eq("status", "to_check")
    .in("id", ids)
    .select("id");
  if (claimError) throw new Error(`setup items claim failed: ${claimError.message}`);
  const release = async (which: string[]) => {
    if (!which.length) return;
    await db
      .from("setup_items")
      .update({ status: "to_check", confirmed_at: null, confirmed_by: null })
      .eq("tenant_id", input.tenantId)
      .in("id", which);
  };
  if ((claimed ?? []).length !== ids.length) {
    await release((claimed ?? []).map((c) => c.id));
    return { ok: false, error: "changed" };
  }
  try {
    return await confirmClaimed(db, { ...input, now, items });
  } catch (error) {
    await release(ids);
    throw error;
  }
}

async function confirmClaimed(
  db: ServiceClient,
  input: { tenantId: string; actor: string; now: string; items: SetupItem[] },
): Promise<ConfirmResult> {
  const { now, items } = input;

  const kbOf = new Map<string, string>();
  const base = { tenantId: input.tenantId, actor: input.actor, now };
  let type: string | null = null;

  for (const i of items.filter((x) => x.kind === "business")) {
    if (i.field === "type") type = i.content;
    else if (i.field === "name") {
      const { error } = await db
        .from("tenants")
        .update({ name: i.content.slice(0, 80), name_pending: false, name_guessed_from: null })
        .eq("id", input.tenantId);
      if (error) throw new Error(`brand name update failed: ${error.message}`);
      await writeAudit(db, {
        tenantId: input.tenantId,
        action: "brand_named",
        actor: input.actor,
        details: { from: "ai_setup" },
      });
    } else if (i.field && FIELD_KB_TITLE[i.field]) {
      kbOf.set(
        i.id,
        await upsertKb(db, { ...base, title: FIELD_KB_TITLE[i.field]!, content: i.content }),
      );
    }
  }

  const offers = items.filter((x) => x.kind === "offer");
  for (const [title, group] of [
    [PRICES_TITLE, offers.filter((o) => o.price)],
    [OFFER_TITLE, offers.filter((o) => !o.price)],
  ] as const) {
    if (!group.length) continue;
    const { data: existing } = await db
      .from("kb_entries")
      .select("content")
      .eq("tenant_id", input.tenantId)
      .ilike("title", title)
      .limit(1)
      .maybeSingle();
    const content = mergeLines(
      existing?.content ?? "",
      group.map((o) => offerLine({ item: o.title, price: o.price })),
    );
    const id = await upsertKb(db, { ...base, title, content });
    for (const o of group) kbOf.set(o.id, id);
  }

  for (const a of items.filter((x) => x.kind === "answer")) {
    kbOf.set(a.id, await upsertKb(db, { ...base, title: a.title, content: a.content }));
  }

  const voice = items
    .filter((x) => x.kind === "voice")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (voice) {
    await saveVoiceProfile(db, {
      tenantId: input.tenantId,
      actor: input.actor,
      voice: { tone: voice.content, examples: voice.examples ?? [] },
      via: "ai_setup",
    });
  }

  for (const i of items) {
    const kbEntryId = kbOf.get(i.id);
    if (!kbEntryId) continue;
    const { error } = await db
      .from("setup_items")
      .update({ kb_entry_id: kbEntryId })
      .eq("id", i.id)
      .eq("tenant_id", input.tenantId);
    if (error) throw new Error(`setup item confirm failed: ${error.message}`);
  }
  await db.from("tenants").update({ ai_setup_reviewed_at: now }).eq("id", input.tenantId);
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "ai_setup_confirmed",
    actor: input.actor,
    details: {
      items: items.length,
      business: items.filter((i) => i.kind === "business").length,
      offers: offers.length,
      prices: offers.filter((o) => o.price).length,
      answers: items.filter((i) => i.kind === "answer").length,
      voice: !!voice,
    },
  });
  return { ok: true, confirmed: items.length, type, kbEntryIds: [...new Set(kbOf.values())] };
}

/** The owner's voice, saved as live (review, or Teach Waggle's Your voice). */
export async function saveVoiceProfile(
  db: ServiceClient,
  input: { tenantId: string; actor: string; voice: VoiceProfile; via: "ai_setup" | "teach" },
): Promise<void> {
  const { error } = await db.from("voice_profiles").upsert(
    {
      tenant_id: input.tenantId,
      tone: input.voice.tone,
      examples: input.voice.examples as Json,
      updated_at: new Date().toISOString(),
      updated_by: input.actor,
    },
    { onConflict: "tenant_id" },
  );
  if (error) throw new Error(`voice profile save failed: ${error.message}`);
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "voice_profile_saved",
    actor: input.actor,
    details: { examples: input.voice.examples.length, via: input.via },
  });
}

// ---------- status: the AI's get_setup_status and the live page ----------

/**
 * The customers' real questions from the newest 30-day read, anonymised (never raw text), at most
 * 15: the grouped top questions first, then questions from single messages.
 */
export async function loadRealQuestions(
  db: ServiceClient,
  tenantId: string,
): Promise<RealQuestion[]> {
  const { data: cu } = await db
    .from("catch_ups")
    .select("id")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!cu) return [];
  const [grouped, { data: rows, error }] = await Promise.all([
    loadTopQuestions(db, tenantId),
    db
      .from("inbound_items")
      .select("text, author_name")
      .eq("catch_up_id", cu.id)
      .in("category", ["faq", "lead"])
      .in("kind", ["comment", "dm"])
      .order("received_at", { ascending: false })
      .limit(150),
  ]);
  if (error) throw new Error(`real questions lookup failed: ${error.message}`);
  return realQuestions(
    grouped.map((g) => ({ question: g.question, count: g.count })),
    (rows ?? []).map((r) => ({ text: r.text, authorName: r.author_name })),
  );
}

async function readState(db: ServiceClient, tenantId: string): Promise<ReadState> {
  const progress = await loadCatchUpProgress(db, tenantId);
  if (progress) return progress.phase === "ready" ? "ready" : "reading";
  const { count } = await db
    .from("social_accounts")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId);
  return count ? "ready" : "not_connected";
}

const countLines = (s: string | undefined) => (s ?? "").split("\n").filter((l) => l.trim()).length;

export interface SetupFacts {
  facts: StatusFacts;
  /** The newest answers written (live page's "latest additions"). */
  latest: { question: string; answer: string }[];
  items: SetupItem[];
}

export async function loadSetupFacts(
  db: ServiceClient,
  tenantId: string,
  reviewUrl: string,
): Promise<SetupFacts> {
  const [items, questions, read, { data: tenant }, { data: kb }, { data: voice }] =
    await Promise.all([
      loadToCheck(db, tenantId),
      loadRealQuestions(db, tenantId),
      readState(db, tenantId),
      db.from("tenants").select("name_pending, business_profile").eq("id", tenantId).maybeSingle(),
      db.from("kb_entries").select("title, content").eq("tenant_id", tenantId).limit(500),
      db.from("voice_profiles").select("tenant_id").eq("tenant_id", tenantId).maybeSingle(),
    ]);
  const titles = (kb ?? []).map((k) => k.title);
  const has = (t: string) => titles.some((x) => x.toLowerCase() === t.toLowerCase());
  const fields: StatusFacts["fields"] = {
    name: tenant ? !tenant.name_pending : false,
    type: !!tenant?.business_profile?.trim(),
  };
  for (const [f, t] of Object.entries(FIELD_KB_TITLE))
    if (t && has(t)) fields[f as BusinessField] = true;
  for (const i of items) if (i.kind === "business" && i.field) fields[i.field] = true;
  const staged = items.filter((i) => i.kind === "offer");
  const liveList = (t: string) =>
    (kb ?? []).find((k) => k.title.toLowerCase() === t.toLowerCase())?.content;
  const livePrices = countLines(liveList(PRICES_TITLE));
  const liveOffers = countLines(liveList(OFFER_TITLE));
  const answersStaged = items.filter((i) => i.kind === "answer");
  return {
    facts: {
      fields,
      offers: staged.length + livePrices + liveOffers,
      prices: staged.filter((o) => o.price).length + livePrices,
      voice: !!voice || items.some((i) => i.kind === "voice"),
      questions,
      answeredTitles: [...titles, ...answersStaged.map((a) => a.title)],
      read,
      toCheck: items.length,
      reviewUrl,
    },
    latest: answersStaged.slice(0, 4).map((a) => ({ question: a.title, answer: a.content })),
    items,
  };
}

export async function loadSetupStatus(
  db: ServiceClient,
  tenantId: string,
  reviewUrl: string,
): Promise<SetupStatus> {
  const { facts } = await loadSetupFacts(db, tenantId, reviewUrl);
  return setupStatus(facts);
}

export interface LiveState extends LiveView {
  latest: { question: string; answer: string }[];
}

export async function loadLiveState(
  db: ServiceClient,
  tenantId: string,
  reviewUrl: string,
): Promise<LiveState> {
  const { facts, latest } = await loadSetupFacts(db, tenantId, reviewUrl);
  return { ...liveView(facts), latest };
}

/** Which assistants this person has connected to this brand (their MCP grants). */
export async function assistantsConnected(
  db: ServiceClient,
  input: { userId: string; tenantId: string },
): Promise<{ names: string[] }> {
  const { data, error } = await db
    .from("mcp_grants")
    .select("client_name")
    .eq("user_id", input.userId)
    .contains("tenant_ids", [input.tenantId]);
  if (error) throw new Error(`mcp grants lookup failed: ${error.message}`);
  return { names: (data ?? []).map((g) => g.client_name) };
}
