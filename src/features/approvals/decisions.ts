import { z } from "zod";
import { closeAnsweredTogether, transitionItem } from "@/features/inbox";
import { writeAudit } from "@/lib/audit";
import { recordJourney } from "@/lib/journey";
import { hasLeakedFields } from "@/lib/draft-leak";
import { queueForOwners, queueQuietly } from "@/lib/crm";
import type { SocialProvider } from "@/lib/social/types";
import type { ServiceClient } from "@/lib/supabase/service";
import { setCommentHidden } from "./hide-spam";
import type { ReplyVia } from "./private-reply";
import { REPLY_MAX } from "./limits";
import { renderTemplate } from "@/lib/social/whatsapp-templates";
import { bookSendSlot } from "./send-schedule";
import { failReason } from "./inbox-data";

// Owner decisions on a waiting draft (PRD F8, docs/tdd.md §7.3). The Server Actions resolve the
// signed-in owner's tenant; everything here is scoped to that tenant id, so a draft or item id
// from another tenant is simply not found.

export { REPLY_MAX };

/** "Your reply" (ownerReplyAction). */
export const ownerReplySchema = z.object({ itemId: z.uuid(), body: z.string() });

export type DecisionResult =
  | { ok: true }
  | {
      ok: false;
      error: "not_found" | "already_decided" | "empty_reply" | "too_long" | "internal_notes";
    };

interface DecisionInput {
  tenantId: string;
  userId: string;
  itemId: string;
  draftId: string;
}

async function loadDecidable(db: ServiceClient, input: DecisionInput) {
  const [{ data: item }, { data: draft }] = await Promise.all([
    db
      .from("inbound_items")
      .select("id, status, kind, social_account_id")
      .eq("id", input.itemId)
      .eq("tenant_id", input.tenantId)
      .maybeSingle(),
    db
      .from("drafts")
      .select("id, body, edited_body, status")
      .eq("id", input.draftId)
      .eq("item_id", input.itemId)
      .eq("tenant_id", input.tenantId)
      .maybeSingle(),
  ]);
  return { item, draft };
}

/**
 * Approve (optionally with an edit): the draft is marked approved first, then the item moves to
 * `sending` for the send step. If the request dies in between, the item is still waiting with an
 * approved draft and approving again completes it.
 */
export async function approveDraft(
  db: ServiceClient,
  /** replyVia (T41): a comment's reply goes under the comment or in the commenter's DMs. */
  input: DecisionInput & { editedBody?: string | null; replyVia?: ReplyVia },
): Promise<DecisionResult> {
  const { item, draft } = await loadDecidable(db, input);
  if (!item || !draft) return { ok: false, error: "not_found" };
  if (item.status !== "awaiting_approval" || !["pending", "approved"].includes(draft.status)) {
    return { ok: false, error: "already_decided" };
  }

  const edited = input.editedBody?.trim();
  if (edited !== undefined && edited.length === 0) return { ok: false, error: "empty_reply" };
  if (edited && edited.length > REPLY_MAX) return { ok: false, error: "too_long" };
  const isEdit = edited !== undefined && edited !== draft.body.trim();

  // Hotfix 26 Nov (rule 6 backstop; policy() refuses it at send time too): a reply with Waggle's
  // internal notes in it never goes out. Nothing changes; the owner edits it first.
  if (hasLeakedFields(edited ?? draft.edited_body ?? draft.body)) {
    await writeAudit(db, {
      tenantId: input.tenantId,
      itemId: item.id,
      action: "send_refused",
      actor: input.userId,
      details: { draftId: draft.id, reason: "internal_notes" },
    });
    return { ok: false, error: "internal_notes" };
  }

  if (draft.status === "pending") {
    const { data: updated, error } = await db
      .from("drafts")
      .update({
        status: "approved",
        edited_body: isEdit ? edited : null,
        ...(item.kind === "comment" && input.replyVia ? { reply_via: input.replyVia } : {}),
        decided_by: input.userId,
        decided_at: new Date().toISOString(),
      })
      .eq("id", draft.id)
      .eq("status", "pending")
      .select("id");
    if (error) throw new Error(`approving draft failed: ${error.message}`);
    if (!updated.length) return { ok: false, error: "already_decided" };
    if (isEdit) {
      await writeAudit(db, {
        tenantId: input.tenantId,
        itemId: item.id,
        action: "draft_edited",
        actor: input.userId,
        details: { draftId: draft.id },
      });
    }
    // P0 D2 (1 Dec): the first reply this person approved for this business.
    await recordJourney(db, {
      userId: input.userId,
      tenantId: input.tenantId,
      step: "first_reply_approved",
      details: { edited: isEdit },
      once: `first_reply_approved:${input.tenantId}`,
    });
    await writeAudit(db, {
      tenantId: input.tenantId,
      itemId: item.id,
      action: "draft_approved",
      actor: input.userId,
      details: {
        draftId: draft.id,
        edited: isEdit,
        ...(item.kind === "comment" && input.replyVia ? { replyVia: input.replyVia } : {}),
      },
    });
  }

  const { applied } = await transitionItem(db, {
    itemId: item.id,
    from: "awaiting_approval",
    event: "send",
    details: { draftId: draft.id, decidedBy: input.userId },
  });
  if (!applied) return { ok: false, error: "already_decided" };
  // Held for the undo window (design.md §4), then spaced from the account's other replies
  // (20 Nov): the job runner won't pick it up before its slot.
  await bookSendSlot(db, {
    itemId: item.id,
    socialAccountId: item.social_account_id,
    earliest: new Date(Date.now() + UNDO_WINDOW_MS),
  });
  // CRM: the organization's first approved draft (once; the dedupe key holds it). Atlas's funnel
  // (19 Nov): signed up → connected → approved a first draft → came back → paid.
  await queueQuietly(async () => {
    const { data: t } = await db
      .from("tenants")
      .select("organization_id")
      .eq("id", input.tenantId)
      .maybeSingle();
    if (!t?.organization_id) return;
    await queueForOwners(db, t.organization_id, {
      event: "first_reply_approved",
      dedupeKey: `first_reply_approved:${t.organization_id}`,
    });
  });
  return { ok: true };
}

/** Reject: the item is closed without sending, then the draft is marked rejected. */
export async function rejectDraft(
  db: ServiceClient,
  input: DecisionInput,
): Promise<DecisionResult> {
  const { item, draft } = await loadDecidable(db, input);
  if (!item || !draft) return { ok: false, error: "not_found" };
  if (item.status !== "awaiting_approval") return { ok: false, error: "already_decided" };

  const { applied } = await transitionItem(db, {
    itemId: item.id,
    from: "awaiting_approval",
    event: "reject",
    details: { draftId: draft.id, decidedBy: input.userId },
  });
  if (!applied) return { ok: false, error: "already_decided" };

  const { error } = await db
    .from("drafts")
    .update({ status: "rejected", decided_by: input.userId, decided_at: new Date().toISOString() })
    .eq("id", draft.id)
    .in("status", ["pending", "approved"]);
  if (error) throw new Error(`rejecting draft failed: ${error.message}`);
  await writeAudit(db, {
    tenantId: input.tenantId,
    itemId: item.id,
    action: "draft_rejected",
    actor: input.userId,
    details: { draftId: draft.id },
  });
  return { ok: true };
}

/** How long the "Sent" row offers Undo (docs/design.md §4). */
export const UNDO_WINDOW_MS = 8_000;

/**
 * Undo an approval within a few seconds, while the reply hasn't started going out: the item goes
 * back to waiting and the draft to pending. Refused once the send step has picked it up (locked
 * or an attempt recorded), so a reply that may be on its way is never "undone" in the app only.
 */
export async function undoApproval(
  db: ServiceClient,
  input: DecisionInput & { now?: Date },
): Promise<DecisionResult> {
  const now = input.now ?? new Date();
  const [{ data: item }, { data: draft }] = await Promise.all([
    db
      .from("inbound_items")
      .select("id, status, locked_at")
      .eq("id", input.itemId)
      .eq("tenant_id", input.tenantId)
      .maybeSingle(),
    db
      .from("drafts")
      .select("id, status, decided_at, send_attempted_at")
      .eq("id", input.draftId)
      .eq("item_id", input.itemId)
      .eq("tenant_id", input.tenantId)
      .maybeSingle(),
  ]);
  if (!item || !draft) return { ok: false, error: "not_found" };
  const recent =
    draft.decided_at &&
    now.getTime() - new Date(draft.decided_at).getTime() <= UNDO_WINDOW_MS + 2_000;
  if (
    item.status !== "sending" ||
    draft.status !== "approved" ||
    draft.send_attempted_at ||
    item.locked_at ||
    !recent
  ) {
    return { ok: false, error: "already_decided" };
  }
  const { applied } = await transitionItem(db, {
    itemId: item.id,
    from: "sending",
    event: "await_approval",
    details: { draftId: draft.id, undoneBy: input.userId },
  });
  if (!applied) return { ok: false, error: "already_decided" };
  await db
    .from("drafts")
    .update({ status: "pending", decided_by: null, decided_at: null, edited_body: null })
    .eq("id", draft.id)
    .eq("status", "approved");
  await writeAudit(db, {
    tenantId: input.tenantId,
    itemId: item.id,
    action: "draft_approval_undone",
    actor: input.userId,
    details: { draftId: draft.id },
  });
  return { ok: true };
}

/** The owner dealt with an escalated or failed item themselves: it leaves "Needs you". */
export async function markHandled(
  db: ServiceClient,
  /** asSpam: "It's spam: hide it" on a message Waggle wasn't sure about. */
  input: { tenantId: string; userId: string; itemId: string; asSpam?: boolean },
): Promise<DecisionResult> {
  const { data: item } = await db
    .from("inbound_items")
    .select("id, status")
    .eq("id", input.itemId)
    .eq("tenant_id", input.tenantId)
    .maybeSingle();
  if (!item) return { ok: false, error: "not_found" };
  if (item.status !== "escalated" && item.status !== "failed") {
    return { ok: false, error: "already_decided" };
  }
  const { applied } = await transitionItem(db, {
    itemId: item.id,
    from: item.status,
    event: "handle",
    details: { handledBy: input.userId, ...(input.asSpam ? { hiddenAsSpam: true } : {}) },
  });
  if (!applied) return { ok: false, error: "already_decided" };
  await writeAudit(db, {
    tenantId: input.tenantId,
    itemId: item.id,
    action: input.asSpam ? "item_hidden_as_spam" : "item_handled",
    actor: input.userId,
    details: {},
  });
  // One reply per conversation (26 Nov): the sender's earlier waiting messages are handled too.
  if (!input.asSpam) await closeAnsweredTogether(db, { itemId: item.id, actor: input.userId });
  return { ok: true };
}

/** Pure: only a message Waggle couldn't read or write a reply for can be tried again (4 Dec). */
export function canRetry(failStep: unknown): boolean {
  const reason = failReason(failStep);
  return reason === "read_failed" || reason === "draft_failed";
}

/**
 * "Try again" (4 Dec): a message that failed before any reply existed goes back to the start, with
 * fresh tries. A reply that couldn't be sent is never retried here (rule 7).
 */
export async function retryItem(
  db: ServiceClient,
  input: { tenantId: string; userId: string; itemId: string },
): Promise<{ ok: true } | { ok: false; error: "not_found" | "already_decided" | "cant_retry" }> {
  const { data: item } = await db
    .from("inbound_items")
    .select("id, status")
    .eq("id", input.itemId)
    .eq("tenant_id", input.tenantId)
    .maybeSingle();
  if (!item) return { ok: false, error: "not_found" };
  if (item.status !== "failed") return { ok: false, error: "already_decided" };
  const { data: failedRow } = await db
    .from("audit_log")
    .select("details")
    .eq("item_id", item.id)
    .eq("action", "status_changed")
    .eq("details->>to", "failed")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const details = (failedRow?.details ?? {}) as Record<string, unknown>;
  if (details.reason !== "fail" || !canRetry(details.step))
    return { ok: false, error: "cant_retry" };
  const { applied } = await transitionItem(db, {
    itemId: item.id,
    from: "failed",
    event: "retry",
    details: { retriedBy: input.userId, step: details.step as string },
  });
  if (!applied) return { ok: false, error: "already_decided" };
  await writeAudit(db, {
    tenantId: input.tenantId,
    itemId: item.id,
    action: "item_retried",
    actor: input.userId,
    details: {},
  });
  return { ok: true };
}

export type HideSpamResult =
  | { ok: true; outcome: "hidden" | "gone" }
  | { ok: false; error: "not_found" | "already_decided" | "hide_failed" };

/**
 * "Hide on Instagram/Facebook" (T40): hide a comment on its post, then it leaves "Needs you" for
 * Ignored (handled as spam). A comment that is already gone is handled the same way: there is
 * nothing left to hide. If hiding fails the item stays where it is, for another try.
 */
export async function hideSpamComment(
  deps: { db: ServiceClient; social: SocialProvider },
  input: { tenantId: string; userId: string; itemId: string },
): Promise<HideSpamResult> {
  const outcome = await setCommentHidden(deps, {
    tenantId: input.tenantId,
    itemId: input.itemId,
    actor: input.userId,
    hidden: true,
  });
  if (outcome === null) return { ok: false, error: "not_found" };
  if (outcome === "failed") return { ok: false, error: "hide_failed" };
  const handled = await markHandled(deps.db, { ...input, asSpam: true });
  // Already handled or ignored (hidden from the Ignored tab): the hide itself is what counted.
  if (!handled.ok && handled.error === "not_found") return { ok: false, error: "not_found" };
  return { ok: true, outcome: outcome === "done" ? "hidden" : "gone" };
}

/** "Unhide" (T40): the comment shows on the post again. The item stays in Ignored. */
export async function unhideComment(
  deps: { db: ServiceClient; social: SocialProvider },
  input: { tenantId: string; userId: string; itemId: string },
): Promise<{ ok: true } | { ok: false; error: "not_found" | "unhide_failed" }> {
  const outcome = await setCommentHidden(deps, {
    tenantId: input.tenantId,
    itemId: input.itemId,
    actor: input.userId,
    hidden: false,
  });
  if (outcome === null) return { ok: false, error: "not_found" };
  return outcome === "failed" ? { ok: false, error: "unhide_failed" } : { ok: true };
}

/**
 * "It's not spam" (T40): the owner corrects Waggle. The item stays in "Needs you" to be answered
 * like any other message; its category becomes unclear (status unchanged, rule 5).
 */
export async function markNotSpam(
  db: ServiceClient,
  input: { tenantId: string; userId: string; itemId: string },
): Promise<DecisionResult> {
  const { data: item } = await db
    .from("inbound_items")
    .select("id, status, category")
    .eq("id", input.itemId)
    .eq("tenant_id", input.tenantId)
    .maybeSingle();
  if (!item) return { ok: false, error: "not_found" };
  if (item.status !== "escalated" || item.category !== "spam") {
    return { ok: false, error: "already_decided" };
  }
  const { error } = await db
    .from("inbound_items")
    .update({ category: "unclear" })
    .eq("id", item.id)
    .eq("category", "spam");
  if (error) throw new Error(`not spam: update failed: ${error.message}`);
  await writeAudit(db, {
    tenantId: input.tenantId,
    itemId: item.id,
    action: "marked_not_spam",
    actor: input.userId,
    details: { from: "spam", to: "unclear" },
  });
  return { ok: true };
}

/**
 * "Reply publicly" (T41): the comment's one DM is spent or its 7 days are over, so the same reply
 * goes under the comment instead. The draft waits for approval again (status via status.ts).
 */
export async function replyPublicly(
  db: ServiceClient,
  input: { tenantId: string; userId: string; itemId: string },
): Promise<DecisionResult> {
  const { data: item } = await db
    .from("inbound_items")
    .select("id, status, kind")
    .eq("id", input.itemId)
    .eq("tenant_id", input.tenantId)
    .maybeSingle();
  if (!item || item.kind !== "comment") return { ok: false, error: "not_found" };
  if (item.status !== "escalated") return { ok: false, error: "already_decided" };
  const { data: draft } = await db
    .from("drafts")
    .select("id")
    .eq("item_id", item.id)
    .eq("reply_via", "dm")
    .eq("status", "failed")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!draft) return { ok: false, error: "not_found" };
  const { error } = await db
    .from("drafts")
    .update({
      status: "pending",
      reply_via: "public",
      send_attempted_at: null,
      decided_by: null,
      decided_at: null,
    })
    .eq("id", draft.id)
    .eq("status", "failed");
  if (error) throw new Error(`reply publicly: draft update failed: ${error.message}`);
  const { applied } = await transitionItem(db, {
    itemId: item.id,
    from: "escalated",
    event: "await_approval",
    details: { draftId: draft.id, replyVia: "public", by: input.userId },
  });
  if (!applied) return { ok: false, error: "already_decided" };
  await writeAudit(db, {
    tenantId: input.tenantId,
    itemId: item.id,
    action: "reply_switched_to_public",
    actor: input.userId,
    details: { draftId: draft.id },
  });
  return { ok: true };
}

export type OwnerReplyResult =
  | { ok: true; draftId: string }
  | {
      ok: false;
      error: "not_found" | "already_decided" | "empty_reply" | "too_long" | "internal_notes";
    };

/**
 * The owner answers a message with their own words (MCP Q1). On a message waiting for approval
 * this is an edited approval. On a message Waggle handed to them (a complaint, an unclear
 * message) it becomes a new draft, written by the owner, sent through the same send step:
 * policy() lets it out within the hard limits, the idempotency key comes with the draft, and the
 * undo window holds it first.
 */
export async function writeOwnerReply(
  db: ServiceClient,
  input: {
    tenantId: string;
    userId: string;
    itemId: string;
    body: string;
    replyVia?: ReplyVia;
    /** The AI assistant that made the call, for the audit trail. */
    via?: Record<string, string>;
  },
): Promise<OwnerReplyResult> {
  const body = input.body.trim();
  if (!body) return { ok: false, error: "empty_reply" };
  if (body.length > REPLY_MAX) return { ok: false, error: "too_long" };
  const { data: item } = await db
    .from("inbound_items")
    .select("id, status, kind, social_account_id")
    .eq("id", input.itemId)
    .eq("tenant_id", input.tenantId)
    .maybeSingle();
  if (!item) return { ok: false, error: "not_found" };

  if (item.status === "awaiting_approval") {
    const { data: draft } = await db
      .from("drafts")
      .select("id")
      .eq("item_id", item.id)
      .eq("tenant_id", input.tenantId)
      .in("status", ["pending", "approved"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!draft) return { ok: false, error: "not_found" };
    const approved = await approveDraft(db, {
      tenantId: input.tenantId,
      userId: input.userId,
      itemId: item.id,
      draftId: draft.id,
      editedBody: body,
      replyVia: input.replyVia,
    });
    return approved.ok ? { ok: true, draftId: draft.id } : approved;
  }
  if (item.status !== "escalated") return { ok: false, error: "already_decided" };

  const now = new Date();
  const { data: draft, error } = await db
    .from("drafts")
    .insert({
      tenant_id: input.tenantId,
      item_id: item.id,
      body,
      status: "approved",
      owner_written: true,
      needs_human: false,
      reply_via: item.kind === "comment" && input.replyVia === "dm" ? "dm" : "public",
      decided_by: input.userId,
      decided_at: now.toISOString(),
    })
    .select("id")
    .single();
  if (error) throw new Error(`owner reply: saving the draft failed: ${error.message}`);

  const { applied } = await transitionItem(db, {
    itemId: item.id,
    from: "escalated",
    event: "send",
    details: { draftId: draft.id, decidedBy: input.userId, ownerWritten: true },
  });
  if (!applied) {
    await db.from("drafts").update({ status: "rejected" }).eq("id", draft.id);
    return { ok: false, error: "already_decided" };
  }
  // Held for the undo window and spaced from the account's other replies, like an approval.
  await bookSendSlot(db, {
    itemId: item.id,
    socialAccountId: item.social_account_id,
    earliest: new Date(now.getTime() + UNDO_WINDOW_MS),
  });
  await writeAudit(db, {
    tenantId: input.tenantId,
    itemId: item.id,
    action: "owner_reply_written",
    actor: input.userId,
    details: {
      draftId: draft.id,
      ...(input.via ? { via: input.via } : {}),
    },
  });
  return { ok: true, draftId: draft.id };
}

export type TemplateReplyResult =
  | { ok: true; draftId: string }
  | {
      ok: false;
      error: "not_found" | "already_decided" | "not_whatsapp" | "template_not_ready" | "needs_more";
    };

/** "Ana Reyes" → "Ana"; a phone number or nothing → "there" ("Hi there"). */
export function firstName(name: string | null): string {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}][\p{L}'-]*$/u.test(first) ? first : "there";
}

/**
 * T67 (design v3 "WhatsApp · window and templates"): after the 24-hour window, the owner restarts
 * the chat with an approved template. It becomes an owner-written draft carrying the template,
 * sent by the same send step: policy() allows a template past the window, nothing else.
 * Only templates with no placeholder or one (the customer's first name).
 */
export async function writeTemplateReply(
  deps: { db: ServiceClient; social: SocialProvider },
  input: { tenantId: string; userId: string; itemId: string; templateId: string },
): Promise<TemplateReplyResult> {
  const { db } = deps;
  const { data } = await db
    .from("inbound_items")
    .select(
      "id, status, kind, author_name, social_account_id, " +
        "social_accounts!inner (platform, zernio_account_id)",
    )
    .eq("id", input.itemId)
    .eq("tenant_id", input.tenantId)
    .maybeSingle();
  const item = data as unknown as {
    id: string;
    status: string;
    kind: string;
    author_name: string | null;
    social_account_id: string;
    social_accounts: { platform: string; zernio_account_id: string };
  } | null;
  if (!item) return { ok: false, error: "not_found" };
  if (item.kind !== "dm" || item.social_accounts.platform !== "whatsapp") {
    return { ok: false, error: "not_whatsapp" };
  }
  if (item.status !== "escalated" && item.status !== "awaiting_approval") {
    return { ok: false, error: "already_decided" };
  }

  const templates = await deps.social.listWhatsAppTemplates({
    accountId: item.social_accounts.zernio_account_id,
    signal: AbortSignal.timeout(15_000),
  });
  const template = templates.find((t) => t.id === input.templateId && t.status === "APPROVED");
  if (!template) return { ok: false, error: "template_not_ready" };
  if (template.variables > 1) return { ok: false, error: "needs_more" };
  const params = template.variables === 1 ? [firstName(item.author_name)] : [];

  // A suggested reply waiting for approval is replaced by the template.
  if (item.status === "awaiting_approval") {
    await db
      .from("drafts")
      .update({ status: "rejected" })
      .eq("item_id", item.id)
      .in("status", ["pending", "approved"]);
  }
  const now = new Date();
  const { data: draft, error } = await db
    .from("drafts")
    .insert({
      tenant_id: input.tenantId,
      item_id: item.id,
      body: renderTemplate(template.body, params) || template.name,
      status: "approved",
      owner_written: true,
      needs_human: false,
      reply_via: "public",
      template: { name: template.name, language: template.language, params },
      decided_by: input.userId,
      decided_at: now.toISOString(),
    })
    .select("id")
    .single();
  if (error) throw new Error(`template reply: saving the draft failed: ${error.message}`);

  const { applied } = await transitionItem(db, {
    itemId: item.id,
    from: item.status as "escalated" | "awaiting_approval",
    event: "send",
    details: { draftId: draft.id, decidedBy: input.userId, template: template.name },
  });
  if (!applied) {
    await db.from("drafts").update({ status: "rejected" }).eq("id", draft.id);
    return { ok: false, error: "already_decided" };
  }
  // Held for the undo window and spaced from the account's other replies, like an approval.
  await bookSendSlot(db, {
    itemId: item.id,
    socialAccountId: item.social_account_id,
    earliest: new Date(now.getTime() + UNDO_WINDOW_MS),
  });
  await writeAudit(db, {
    tenantId: input.tenantId,
    itemId: item.id,
    action: "template_reply_written",
    actor: input.userId,
    details: { draftId: draft.id, template: template.name, language: template.language },
  });
  return { ok: true, draftId: draft.id };
}
