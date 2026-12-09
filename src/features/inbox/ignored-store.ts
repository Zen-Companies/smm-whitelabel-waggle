import type { ServiceClient } from "@/lib/supabase/service";
import { isIgnoredSender } from "./ignored-people";
import { transitionItem, type ItemStatus } from "./status";

// Ignore a person (9 Dec): the database side used at arrival and by the job runner. One check at
// arrival (insertInboundItem) stores an ignored person's message straight as Hidden; the runner
// checks again before any step, for anything that slipped past (stored by an older path, or the
// person was ignored while it waited). Never logs message text (rule 10).

/** Whether this sender is ignored on this account now. */
export async function isSenderIgnored(
  db: ServiceClient,
  input: { tenantId: string; socialAccountId: string; senderKey: string | null },
): Promise<boolean> {
  if (!input.senderKey) return false;
  const { data, error } = await db
    .from("inbox_senders")
    .select("ignored_at")
    .eq("tenant_id", input.tenantId)
    .eq("social_account_id", input.socialAccountId)
    .eq("sender_key", input.senderKey)
    .maybeSingle();
  if (error) throw new Error(`inbox_senders lookup failed: ${error.message}`);
  return isIgnoredSender(data);
}

/**
 * A message from an ignored person goes to Hidden through the status machine (rule 5): no
 * classifier, no draft, no lead, no alert. `from` is the status it is in (`new` at arrival).
 * Returns true when it was hidden here.
 */
export async function hideIfIgnoredPerson(
  db: ServiceClient,
  input: {
    tenantId: string;
    socialAccountId: string;
    itemId: string;
    senderKey: string | null;
    from?: ItemStatus;
  },
): Promise<boolean> {
  if (!(await isSenderIgnored(db, input))) return false;
  const { applied } = await transitionItem(db, {
    itemId: input.itemId,
    from: input.from ?? "new",
    event: "ignored_person",
    details: { policyReason: "ignored_person" },
  });
  if (applied && (input.from ?? "new") !== "new") {
    // A draft written before the check is dropped, never sent.
    const { error } = await db
      .from("drafts")
      .update({ status: "rejected" })
      .eq("item_id", input.itemId)
      .eq("status", "pending");
    if (error) throw new Error(`drafts update failed: ${error.message}`);
  }
  return applied;
}

/** The job runner's check: the item's sender, read from the item itself. */
export async function hideClaimedIfIgnored(
  db: ServiceClient,
  item: { id: string; tenantId: string; socialAccountId: string; kind: string; status: ItemStatus },
): Promise<boolean> {
  if (item.kind !== "dm" && item.kind !== "comment") return false;
  const { data, error } = await db
    .from("inbound_items")
    .select("sender_key")
    .eq("id", item.id)
    .maybeSingle();
  if (error) throw new Error(`inbound_items lookup failed: ${error.message}`);
  return hideIfIgnoredPerson(db, {
    tenantId: item.tenantId,
    socialAccountId: item.socialAccountId,
    itemId: item.id,
    senderKey: data?.sender_key ?? null,
    from: item.status,
  });
}
