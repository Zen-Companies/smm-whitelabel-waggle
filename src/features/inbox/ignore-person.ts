import { writeAudit } from "@/lib/audit";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  IGNORE_MAX_ITEMS,
  ignoreAuditSchema,
  ignoredPersonName,
  senderKeyOf,
  undoPlan,
  UNDO_IGNORE_WINDOW_MS,
  type HiddenItem,
} from "./ignored-people";
import {
  IGNORABLE_STATUSES,
  isIgnorableStatus,
  restoreIgnoredItem,
  transitionItem,
} from "./status";

// Ignore a person (approved 9 Dec): "Ignore this person", Undo, and Stop ignoring. Run with the
// service role after the caller checked the role (Owners and Admins). Audit rows carry ids only,
// never names or message text (rules 10, 11).

export type PersonResult =
  { ok: true; hidden?: number; restored?: number } | { error: "not_found" };

interface Person {
  itemId: string;
  socialAccountId: string;
  senderKey: string;
}

/** The person behind one of their messages (`itemId`) in this brand; null if there's none. */
async function personOf(
  db: ServiceClient,
  tenantId: string,
  itemId: string,
): Promise<Person | null> {
  const { data, error } = await db
    .from("inbound_items")
    .select("id, kind, social_account_id, sender_key")
    .eq("id", itemId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(`inbound_items lookup failed: ${error.message}`);
  if (!data) return null;
  const senderKey = senderKeyOf({ kind: data.kind, senderKey: data.sender_key });
  return senderKey ? { itemId: data.id, socialAccountId: data.social_account_id, senderKey } : null;
}

/**
 * "Ignore this person": from now on their messages on this account go to Hidden. The ones
 * waiting now move to Hidden too (through the status machine), their waiting drafts are dropped
 * (never sent), and alerts not yet sent about them are cancelled. One `person_ignored` audit row
 * keeps what Undo needs to put them back.
 */
export async function ignorePerson(
  db: ServiceClient,
  input: { tenantId: string; actor: string; itemId: string; now?: Date },
): Promise<PersonResult> {
  const person = await personOf(db, input.tenantId, input.itemId);
  if (!person) return { error: "not_found" };
  const now = (input.now ?? new Date()).toISOString();

  const { error: upsertError } = await db.from("inbox_senders").upsert(
    {
      tenant_id: input.tenantId,
      social_account_id: person.socialAccountId,
      sender_key: person.senderKey,
      ignored_at: now,
      ignored_by: input.actor,
      updated_at: now,
    },
    { onConflict: "tenant_id,social_account_id,sender_key" },
  );
  if (upsertError) throw new Error(`inbox_senders upsert failed: ${upsertError.message}`);

  const { data: waiting, error: waitingError } = await db
    .from("inbound_items")
    .select("id, status")
    .eq("tenant_id", input.tenantId)
    .eq("social_account_id", person.socialAccountId)
    .eq("sender_key", person.senderKey)
    .in("status", [...IGNORABLE_STATUSES])
    .order("received_at", { ascending: false })
    .limit(IGNORE_MAX_ITEMS);
  if (waitingError) throw new Error(`inbound_items lookup failed: ${waitingError.message}`);

  const moved: { itemId: string; from: HiddenItem["from"] }[] = [];
  for (const row of waiting ?? []) {
    if (!isIgnorableStatus(row.status)) continue;
    const { applied } = await transitionItem(db, {
      itemId: row.id,
      from: row.status,
      event: "ignored_person",
      details: { policyReason: "ignored_person", by: input.actor },
    });
    if (applied) moved.push({ itemId: row.id, from: row.status });
  }
  const ids = moved.map((m) => m.itemId);

  const dropped = new Map<string, string[]>();
  if (ids.length) {
    const { data: drafts, error: draftError } = await db
      .from("drafts")
      .update({ status: "rejected" })
      .in("item_id", ids)
      .eq("status", "pending")
      .select("id, item_id");
    if (draftError) throw new Error(`drafts update failed: ${draftError.message}`);
    for (const d of drafts ?? []) dropped.set(d.item_id, [...(dropped.get(d.item_id) ?? []), d.id]);
    await quietAlerts(db, input.tenantId, ids, now);
  }

  const hidden: HiddenItem[] = moved.map((m) => ({ ...m, draftIds: dropped.get(m.itemId) ?? [] }));
  await writeAudit(db, {
    tenantId: input.tenantId,
    itemId: person.itemId,
    action: "person_ignored",
    actor: input.actor,
    details: { itemId: person.itemId, socialAccountId: person.socialAccountId, hidden },
  });
  return { ok: true, hidden: hidden.length };
}

/**
 * Nothing about them reaches the emails or the bell: alerts not yet sent are cancelled (like an
 * owner's disconnect, accounts/events.ts), entries waiting for a summary are dropped, and their
 * notifications are marked read.
 */
async function quietAlerts(db: ServiceClient, tenantId: string, itemIds: string[], now: string) {
  const { data: alerts, error } = await db
    .from("alerts")
    .select("id, status")
    .eq("tenant_id", tenantId)
    .in("item_id", itemIds)
    .in("status", ["pending", "batched"]);
  if (error) throw new Error(`alerts lookup failed: ${error.message}`);
  const pending = (alerts ?? []).filter((a) => a.status === "pending").map((a) => a.id);
  if (pending.length) {
    const { error: cancelError } = await db
      .from("alerts")
      .update({ status: "logged", last_error: "person_ignored" })
      .in("id", pending)
      .eq("status", "pending");
    if (cancelError) throw new Error(`alerts update failed: ${cancelError.message}`);
  }
  const all = (alerts ?? []).map((a) => a.id);
  if (all.length) {
    const { error: digestError } = await db
      .from("alert_digest_entries")
      .delete()
      .in("alert_id", all)
      .is("sent_at", null)
      .is("claimed_at", null);
    if (digestError) throw new Error(`digest entries delete failed: ${digestError.message}`);
  }
  const { error: readError } = await db
    .from("notifications")
    .update({ read_at: now })
    .eq("tenant_id", tenantId)
    .in("item_id", itemIds)
    .is("read_at", null);
  if (readError) throw new Error(`notifications update failed: ${readError.message}`);
}

/**
 * Stop ignoring: new messages from them are handled as before; what's already hidden stays
 * hidden. `from: "undo"` (the few seconds after Ignore) also puts back what that Ignore hid, to
 * the status each had, with its dropped drafts waiting again: only this person's own Ignore in
 * this brand in the last few minutes (its audit row), and only messages still hidden.
 */
export async function unignorePerson(
  db: ServiceClient,
  input: {
    tenantId: string;
    actor: string;
    itemId: string;
    from: "undo" | "conversation" | "settings";
    now?: Date;
  },
): Promise<PersonResult> {
  const person = await personOf(db, input.tenantId, input.itemId);
  if (!person) return { error: "not_found" };
  const now = input.now ?? new Date();

  const { error: clearError } = await db
    .from("inbox_senders")
    .update({ ignored_at: null, ignored_by: null, updated_at: now.toISOString() })
    .eq("tenant_id", input.tenantId)
    .eq("social_account_id", person.socialAccountId)
    .eq("sender_key", person.senderKey);
  if (clearError) throw new Error(`inbox_senders update failed: ${clearError.message}`);

  let restored = 0;
  if (input.from === "undo") {
    const { data: rows, error } = await db
      .from("audit_log")
      .select("details")
      .eq("tenant_id", input.tenantId)
      .eq("action", "person_ignored")
      .eq("actor", input.actor)
      .eq("details->>itemId", person.itemId)
      .gte("created_at", new Date(now.getTime() - UNDO_IGNORE_WINDOW_MS).toISOString())
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) throw new Error(`audit_log lookup failed: ${error.message}`);
    const saved = ignoreAuditSchema.safeParse(rows?.[0]?.details);
    // Only the same person's messages, whatever the row says.
    const hidden =
      saved.success && saved.data.socialAccountId === person.socialAccountId
        ? saved.data.hidden
        : [];
    if (hidden.length) {
      const { data: current, error: currentError } = await db
        .from("inbound_items")
        .select("id, status")
        .eq("tenant_id", input.tenantId)
        .eq("social_account_id", person.socialAccountId)
        .eq("sender_key", person.senderKey)
        .in(
          "id",
          hidden.map((h) => h.itemId),
        );
      if (currentError) throw new Error(`inbound_items lookup failed: ${currentError.message}`);
      const plan = undoPlan(hidden, new Map((current ?? []).map((r) => [r.id, r.status])));
      for (const h of plan) {
        const { applied } = await restoreIgnoredItem(db, {
          itemId: h.itemId,
          to: h.from,
          details: { by: input.actor },
        });
        if (!applied) continue;
        restored += 1;
        if (h.draftIds.length) {
          const { error: draftError } = await db
            .from("drafts")
            .update({ status: "pending" })
            .in("id", h.draftIds)
            .eq("item_id", h.itemId)
            .eq("status", "rejected");
          if (draftError) throw new Error(`drafts update failed: ${draftError.message}`);
        }
      }
    }
  }

  await writeAudit(db, {
    tenantId: input.tenantId,
    itemId: person.itemId,
    action: "person_unignored",
    actor: input.actor,
    details: {
      itemId: person.itemId,
      socialAccountId: person.socialAccountId,
      from: input.from,
      ...(input.from === "undo" ? { restored } : {}),
    },
  });
  return { ok: true, restored };
}

/**
 * Whether the person behind `itemId` is ignored now (for the conversation's "You're ignoring"
 * line). Read with any client that can see inbox_senders (members read, RLS).
 */
export async function personIgnoredAt(
  db: Pick<ServiceClient, "from">,
  tenantId: string,
  itemId: string,
): Promise<string | null> {
  const { data: item } = await db
    .from("inbound_items")
    .select("kind, social_account_id, sender_key")
    .eq("id", itemId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  const senderKey = item ? senderKeyOf({ kind: item.kind, senderKey: item.sender_key }) : null;
  if (!item || !senderKey) return null;
  const { data } = await db
    .from("inbox_senders")
    .select("ignored_at")
    .eq("tenant_id", tenantId)
    .eq("social_account_id", item.social_account_id)
    .eq("sender_key", senderKey)
    .maybeSingle();
  return data?.ignored_at ?? null;
}

export interface IgnoredPerson {
  /** Their latest message: the handle Stop ignoring uses (never the sender key itself). */
  itemId: string;
  name: string;
  platform: string;
  ignoredAt: string;
}

/** Settings › Ignored people: everyone ignored in this brand, newest first. */
export async function listIgnoredPeople(
  db: Pick<ServiceClient, "from">,
  tenantId: string,
): Promise<IgnoredPerson[]> {
  const { data: senders, error } = await db
    .from("inbox_senders")
    .select("social_account_id, sender_key, ignored_at")
    .eq("tenant_id", tenantId)
    .not("ignored_at", "is", null)
    .order("ignored_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(`inbox_senders lookup failed: ${error.message}`);
  const people = await Promise.all(
    (senders ?? []).map(async (s) => {
      const [{ data: item }, { data: conversation }] = await Promise.all([
        db
          .from("inbound_items")
          .select("id, author_name, social_accounts (platform)")
          .eq("tenant_id", tenantId)
          .eq("social_account_id", s.social_account_id)
          .eq("sender_key", s.sender_key)
          .order("received_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        // Their DM conversation's name (what the Inbox conversation shows): stable, unlike the
        // latest message's author, which is a handle on a comment.
        db
          .from("conversations")
          .select("participant_name")
          .eq("tenant_id", tenantId)
          .eq("social_account_id", s.social_account_id)
          .eq("participant_external_id", s.sender_key)
          .not("participant_name", "is", null)
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle(),
      ]);
      if (!item || !s.ignored_at) return null;
      const row = item as unknown as {
        id: string;
        author_name: string | null;
        social_accounts: { platform: string } | null;
      };
      return {
        itemId: row.id,
        name: ignoredPersonName({
          conversationName: conversation?.participant_name,
          latestAuthorName: row.author_name,
        }),
        platform: row.social_accounts?.platform ?? "instagram",
        ignoredAt: s.ignored_at,
      };
    }),
  );
  return people.filter((p): p is IgnoredPerson => p !== null);
}

/**
 * Decision 2 (9 Dec): Contacts leaves ignored people out. Their Zernio contact ids, from their
 * conversations on the account they're ignored on. Members read (RLS); ids only.
 */
export async function ignoredContactIds(
  db: Pick<ServiceClient, "from">,
  tenantId: string,
): Promise<Set<string>> {
  const { data: senders, error } = await db
    .from("inbox_senders")
    .select("social_account_id, sender_key")
    .eq("tenant_id", tenantId)
    .not("ignored_at", "is", null)
    .limit(500);
  if (error) throw new Error(`inbox_senders lookup failed: ${error.message}`);
  const ids = new Set<string>();
  const byAccount = new Map<string, string[]>();
  for (const s of senders ?? []) {
    byAccount.set(s.social_account_id, [
      ...(byAccount.get(s.social_account_id) ?? []),
      s.sender_key,
    ]);
  }
  for (const [accountId, keys] of byAccount) {
    const { data: conversations, error: convError } = await db
      .from("conversations")
      .select("zernio_contact_id")
      .eq("tenant_id", tenantId)
      .eq("social_account_id", accountId)
      .in("participant_external_id", keys)
      .not("zernio_contact_id", "is", null);
    if (convError) throw new Error(`conversations lookup failed: ${convError.message}`);
    for (const c of conversations ?? []) if (c.zernio_contact_id) ids.add(c.zernio_contact_id);
  }
  return ids;
}
