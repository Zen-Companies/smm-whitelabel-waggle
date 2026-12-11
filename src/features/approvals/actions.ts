"use server";

import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { setAutomationsPaused } from "@/features/automations/server";
import { planAllowsAutoReply, replyLimitReached, upgradeLine } from "@/features/billing";
import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import { createServerSupabase } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { AUTONOMY_MODES, modeAllowed, SETTABLE_CATEGORIES } from "./autonomy";
import { getSocialProvider } from "@/lib/social";
import {
  approveDraft,
  hideSpamComment,
  markHandled,
  markNotSpam,
  replyPublicly,
  unhideComment,
  rejectDraft,
  REPLY_MAX,
  retryItem,
  undoApproval,
  writeOwnerReply,
  writeTemplateReply,
  type DecisionResult,
} from "./decisions";
import { writeRepliesForWaiting } from "./replies-back";
import { sendApprovedReplyAfterUndoWindow } from "./send-now";
import { retryNow } from "./retry-now";
import { getProductionSteps } from "@/features/inbox";
import type { FirstApproval } from "./first-approval";
import { loadFirstApproval } from "./first-approval-data";
import { loadSendingProgress } from "./send-schedule";
import type { SendingProgress } from "./send-spacing";

export interface AutonomyFormState {
  error?: string;
  saved?: boolean;
}

// Unclear messages and complaints (2 Dec): Off or Ask me first, never Auto-reply.
const schema = z
  .object({
    category: z.enum(SETTABLE_CATEGORIES),
    mode: z.enum(AUTONOMY_MODES),
  })
  .refine((v) => modeAllowed(v.category, v.mode));

/** Owner changes a category's mode (PRD F9). Applies to the next item in that category. */
export async function updateAutonomyMode(
  _prev: AutonomyFormState,
  formData: FormData,
): Promise<AutonomyFormState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Choose a valid mode." };
  const { category, mode } = parsed.data;
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  // Free approves every reply (19 Nov): replying on its own is Solo and up.
  if (mode === "auto" && !(await planAllowsAutoReply(getServiceClient(), tenant.id))) {
    return {
      error: `On Free, you approve every reply. ${upgradeLine("auto_reply")} See Your plan.`,
    };
  }

  // Through RLS: the owner may update `mode` on their own tenant's rows only.
  const supabase = await createServerSupabase();
  const { data: before } = await supabase
    .from("autonomy_settings")
    .select("mode")
    .eq("tenant_id", tenant.id)
    .eq("category", category)
    .single();
  const { data, error } = await supabase
    .from("autonomy_settings")
    .update({ mode })
    .eq("tenant_id", tenant.id)
    .eq("category", category)
    .select("mode");
  if (error || !data?.length) return { error: "Couldn't save. Please try again." };

  if (before?.mode !== mode) {
    await writeAudit(getServiceClient(), {
      tenantId: tenant.id,
      action: "autonomy_mode_changed",
      actor: tenant.userId,
      details: { category, from: before?.mode ?? null, to: mode },
    });
  }
  revalidatePath("/settings", "layout");
  revalidatePath("/teach");
  return { saved: true };
}

/**
 * After paying when out of replies (Playbook round 2, 26 Nov): the messages that waited get
 * replies written, through the draft step and policy() as usual (the owner's reply mode).
 */
export async function writeRepliesAfterUpgrade(): Promise<{ count: number } | { error: string }> {
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const db = getServiceClient();
  const now = new Date();
  // Still out (the plan hasn't changed yet): nothing to write with.
  if (await replyLimitReached(db, tenant.id, now)) return { error: "Still out of replies." };
  try {
    const count = await writeRepliesForWaiting(db, {
      tenantId: tenant.id,
      actor: tenant.userId,
      now,
    });
    revalidatePath("/inbox", "layout");
    return { count };
  } catch (e) {
    console.error("approvals: replies back failed", {
      tenantId: tenant.id,
      error: e instanceof Error ? e.message : "unknown",
    });
    return { error: "Couldn't start the replies." };
  }
}

export interface DecisionFormState {
  error?: string;
  /** Approved: the card collapses into "Sent to [name]" with Undo (design.md §4). */
  approved?: { at: string };
  /** The organization's first approved reply: the moment is named in place (20 Nov). */
  first?: FirstApproval;
  rejected?: boolean;
}

const decisionSchema = z.object({
  intent: z.enum(["approve", "reject"]),
  itemId: z.uuid(),
  draftId: z.uuid(),
  body: z.string().optional(),
  replyVia: z.enum(["public", "dm"]).optional(),
});

const DECISION_ERRORS: Record<Exclude<DecisionResult, { ok: true }>["error"], string> = {
  not_found: "This message is no longer here.",
  already_decided: "This reply was already handled.",
  empty_reply: "The reply can't be empty.",
  too_long: `Keep the reply under ${REPLY_MAX} characters.`,
  internal_notes: "This reply has Waggle's internal notes in it. Edit it before sending.",
};

/** Approve as is, approve an edited reply, or don't reply (PRD F8). Tenant from the session. */
export async function decideDraft(
  _prev: DecisionFormState,
  formData: FormData,
): Promise<DecisionFormState> {
  const parsed = decisionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Something went wrong. Please reload." };
  const { intent, itemId, draftId, body, replyVia } = parsed.data;
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const db = getServiceClient();
  const input = { tenantId: tenant.id, userId: tenant.userId, itemId, draftId };

  if (intent === "reject") {
    const result = await rejectDraft(db, input);
    revalidatePath("/inbox", "layout");
    return result.ok ? { rejected: true } : { error: DECISION_ERRORS[result.error] };
  }
  const result = await approveDraft(db, { ...input, editedBody: body ?? null, replyVia });
  if (!result.ok) return { error: DECISION_ERRORS[result.error] };
  // Sent right after the undo window rather than on the next cron tick.
  after(() => sendApprovedReplyAfterUndoWindow(db, itemId));
  const first = await loadFirstApproval(db, { tenantId: tenant.id, itemId, draftId });
  // No revalidate here: the card shows the Sent row with Undo first, then refreshes itself.
  return { approved: { at: new Date().toISOString() }, ...(first ? { first } : {}) };
}

export interface SendAllState {
  error?: string;
  sent?: number;
  /** Already handled elsewhere (sent, edited or answered) since the page loaded. */
  skipped?: number;
}

const pairSchema = z
  .array(z.tuple([z.uuid(), z.uuid()]))
  .min(1)
  .max(50);

/**
 * Today's "Send all" (T71): approves every reply the owner was shown, as is, after the owner
 * confirmed in place (design.md §4 bulk actions). Each goes through the same approval as a
 * single Send, so policy and the undo window still apply before it leaves.
 */
export async function sendAllReadyAction(
  _prev: SendAllState,
  formData: FormData,
): Promise<SendAllState> {
  const parsed = pairSchema.safeParse(formData.getAll("pair").map((v) => String(v).split(":")));
  if (!parsed.success) return { error: "Something went wrong. Please reload." };
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const db = getServiceClient();
  let sent = 0;
  let skipped = 0;
  const approved: string[] = [];
  for (const [itemId, draftId] of parsed.data) {
    const result = await approveDraft(db, {
      tenantId: tenant.id,
      userId: tenant.userId,
      itemId,
      draftId,
      editedBody: null,
    });
    if (result.ok) {
      sent += 1;
      approved.push(itemId);
    } else skipped += 1;
  }
  // Each waits out the undo window and claims only its own item, so they run side by side.
  after(() => Promise.all(approved.map((itemId) => sendApprovedReplyAfterUndoWindow(db, itemId))));
  revalidatePath("/today");
  revalidatePath("/inbox", "layout");
  return { sent, skipped };
}

export interface OwnerReplyState {
  error?: string;
  sent?: { at: string };
}

/**
 * T72: on a message Waggle handed to the owner, "Your reply" sends the owner's own words from the
 * Inbox (same send step, policy and undo window as an approval; `writeOwnerReply`).
 */
export async function ownerReplyAction(
  _prev: OwnerReplyState,
  formData: FormData,
): Promise<OwnerReplyState> {
  const parsed = z
    .object({ itemId: z.uuid(), body: z.string() })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Something went wrong. Please reload." };
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const db = getServiceClient();
  const result = await writeOwnerReply(db, {
    tenantId: tenant.id,
    userId: tenant.userId,
    itemId: parsed.data.itemId,
    body: parsed.data.body,
  });
  if (!result.ok) return { error: DECISION_ERRORS[result.error] };
  after(() => sendApprovedReplyAfterUndoWindow(db, parsed.data.itemId));
  return { sent: { at: new Date().toISOString() } };
}

/** Undo within the window: the reply goes back to waiting (design.md §4). */
export async function undoApprovalAction(
  _prev: DecisionFormState,
  formData: FormData,
): Promise<DecisionFormState> {
  const parsed = decisionSchema
    .pick({ itemId: true, draftId: true })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Something went wrong. Please reload." };
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const result = await undoApproval(getServiceClient(), {
    tenantId: tenant.id,
    userId: tenant.userId,
    ...parsed.data,
  });
  revalidatePath("/inbox", "layout");
  return result.ok ? {} : { error: "Too late to undo: the reply is already on its way." };
}

/** The owner replied on the platform (or nothing is needed): it leaves "Needs you". */
export async function markHandledAction(
  _prev: DecisionFormState,
  formData: FormData,
): Promise<DecisionFormState> {
  const parsed = z
    .object({ itemId: z.uuid(), asSpam: z.literal("1").optional() })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Something went wrong. Please reload." };
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const ids = { tenantId: tenant.id, userId: tenant.userId, itemId: parsed.data.itemId };
  // "It's spam: hide it" on a comment also hides it on the post (T40). A DM can't be hidden, so
  // it only leaves the inbox (hideSpamComment answers not_found for anything but a comment).
  if (parsed.data.asSpam === "1") {
    const hidden = await hideSpamComment(
      { db: getServiceClient(), social: getSocialProvider() },
      ids,
    );
    if (hidden.ok || hidden.error !== "not_found") {
      revalidatePath("/inbox", "layout");
      if (hidden.ok) return {};
      return {
        error:
          hidden.error === "hide_failed"
            ? "Couldn't hide it just now. Please try again in a minute."
            : DECISION_ERRORS[hidden.error],
      };
    }
  }
  const result = await markHandled(getServiceClient(), {
    ...ids,
    asSpam: parsed.data.asSpam === "1",
  });
  revalidatePath("/inbox", "layout");
  return result.ok ? {} : { error: DECISION_ERRORS[result.error] };
}

/** "Try again" on a message Waggle couldn't read or answer (4 Dec). Feedback in place. */
export async function retryItemAction(
  _prev: DecisionFormState & { retried?: boolean },
  formData: FormData,
): Promise<DecisionFormState & { retried?: boolean }> {
  const parsed = z.object({ itemId: z.uuid() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Something went wrong. Please reload." };
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const result = await retryItem(getServiceClient(), {
    tenantId: tenant.id,
    userId: tenant.userId,
    itemId: parsed.data.itemId,
  });
  // Read and answered right away; the job runner covers it if this run can't (4 Dec).
  if (result.ok) {
    after(() =>
      retryNow({ db: getServiceClient(), steps: getProductionSteps() }, parsed.data.itemId).catch(
        (error) => {
          // Ids only (rule 10); the job runner still picks it up.
          Sentry.captureException(error, { extra: { itemId: parsed.data.itemId } });
        },
      ),
    );
  }
  revalidatePath("/inbox", "layout");
  if (result.ok) return { retried: true };
  if (result.error === "cant_retry") return { error: "This one can't be tried again." };
  return { error: DECISION_ERRORS[result.error] };
}

export interface SpamFormState {
  error?: string;
  /** "gone": the platform says the comment no longer exists. */
  outcome?: "hidden" | "gone" | "unhidden" | "not_spam";
}

const itemOnly = z.object({ itemId: z.uuid() });

/** "Hide on Instagram/Facebook" on a spam comment (T40). Feedback in place, never a toast. */
export async function hideSpamAction(
  _prev: SpamFormState,
  formData: FormData,
): Promise<SpamFormState> {
  const parsed = itemOnly.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Something went wrong. Please reload." };
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const result = await hideSpamComment(
    { db: getServiceClient(), social: getSocialProvider() },
    { tenantId: tenant.id, userId: tenant.userId, itemId: parsed.data.itemId },
  );
  revalidatePath("/inbox", "layout");
  if (result.ok) return { outcome: result.outcome };
  return {
    error:
      result.error === "hide_failed"
        ? "Couldn't hide it just now. Please try again in a minute."
        : DECISION_ERRORS[result.error],
  };
}

/** "Unhide" (T40): the comment shows on the post again. */
export async function unhideAction(
  _prev: SpamFormState,
  formData: FormData,
): Promise<SpamFormState> {
  const parsed = itemOnly.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Something went wrong. Please reload." };
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const result = await unhideComment(
    { db: getServiceClient(), social: getSocialProvider() },
    { tenantId: tenant.id, userId: tenant.userId, itemId: parsed.data.itemId },
  );
  revalidatePath("/inbox", "layout");
  if (result.ok) return { outcome: "unhidden" };
  return {
    error:
      result.error === "unhide_failed"
        ? "Couldn't unhide it just now. Please try again in a minute."
        : DECISION_ERRORS.not_found,
  };
}

/** "It's not spam" (T40): it stays in For you, to answer like any other message. */
export async function notSpamAction(
  _prev: SpamFormState,
  formData: FormData,
): Promise<SpamFormState> {
  const parsed = itemOnly.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Something went wrong. Please reload." };
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const result = await markNotSpam(getServiceClient(), {
    tenantId: tenant.id,
    userId: tenant.userId,
    itemId: parsed.data.itemId,
  });
  revalidatePath("/inbox", "layout");
  return result.ok ? { outcome: "not_spam" } : { error: DECISION_ERRORS[result.error] };
}

/** "Reply publicly" (T41): a comment's DM couldn't go out, so it waits for approval again. */
export async function replyPubliclyAction(
  _prev: DecisionFormState,
  formData: FormData,
): Promise<DecisionFormState> {
  const parsed = itemOnly.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Something went wrong. Please reload." };
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const result = await replyPublicly(getServiceClient(), {
    tenantId: tenant.id,
    userId: tenant.userId,
    itemId: parsed.data.itemId,
  });
  revalidatePath("/inbox", "layout");
  return result.ok ? {} : { error: DECISION_ERRORS[result.error] };
}

export type AutoHideFormState = { error?: string; saved?: boolean };

/** "Hide spam comments for me" (T40), Settings → Replies. Off by default. */
export async function setAutoHideSpam(
  _prev: AutoHideFormState,
  formData: FormData,
): Promise<AutoHideFormState> {
  const on = formData.get("autoHide") === "on";
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("tenants")
    .update({ auto_hide_spam: on })
    .eq("id", tenant.id)
    .select("id");
  if (error || !data?.length) return { error: "Couldn't change that. Please try again." };
  await writeAudit(getServiceClient(), {
    tenantId: tenant.id,
    action: on ? "auto_hide_spam_on" : "auto_hide_spam_off",
    actor: tenant.userId,
    details: {},
  });
  revalidatePath("/settings", "layout");
  revalidatePath("/teach");
  return { saved: true };
}

export type PauseFormState = { error?: string; savedAt?: number };

const pauseSchema = z.object({
  replies: z.enum(["true", "false"]),
  automations: z.enum(["true", "false"]),
});

/**
 * "Pause all replies" (T27; three choices since the Teach redesign part 3, decision 11): Waggle's
 * own replies (replies_paused: nothing Waggle writes goes out; policy() and the send step read
 * the switch, no item's status changes) and the brand's Zernio automations (switched off; turning
 * them back on switches on only the ones that were on). Owners and admins; both audited.
 */
export async function setRepliesPaused(
  _prev: PauseFormState,
  formData: FormData,
): Promise<PauseFormState> {
  const parsed = pauseSchema.safeParse({
    replies: formData.get("replies"),
    automations: formData.get("automations"),
  });
  if (!parsed.success) return { error: "Something went wrong. Reload the page." };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const replies = parsed.data.replies === "true";
  const automations = parsed.data.automations === "true";
  const db = getServiceClient();
  const { data: now, error } = await db
    .from("tenants")
    .select("replies_paused, automations_paused")
    .eq("id", tenant.id)
    .single();
  if (error || !now) return { error: "Couldn't change that. Please try again." };
  if (now.replies_paused !== replies) {
    const { error: e } = await db
      .from("tenants")
      .update({ replies_paused: replies })
      .eq("id", tenant.id);
    if (e) return { error: "Couldn't change that. Please try again." };
    await writeAudit(db, {
      tenantId: tenant.id,
      action: replies ? "replies_paused" : "replies_resumed",
      actor: tenant.userId,
    });
  }
  let failed = false;
  if (now.automations_paused !== automations) {
    try {
      await setAutomationsPaused(
        { db, social: getSocialProvider() },
        {
          tenantId: tenant.id,
          profileId: tenant.zernioProfileId,
          paused: automations,
          actor: tenant.userId,
        },
      );
    } catch (e) {
      Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "setAutomationsPaused" } });
      failed = true;
    }
  }
  revalidatePath("/settings", "layout");
  revalidatePath("/teach", "layout");
  revalidatePath("/automations", "layout");
  revalidatePath("/inbox");
  if (failed) {
    return {
      error: automations
        ? "Automations couldn't be paused right now. Try again in a moment."
        : "Automations couldn't be turned back on right now. Try again in a moment.",
    };
  }
  return { savedAt: Date.now() };
}

const TEMPLATE_ERRORS: Record<string, string> = {
  not_found: "This message is gone. Reload the page.",
  already_decided: "This message was already dealt with.",
  not_whatsapp: "Templates are for WhatsApp chats only.",
  template_not_ready: "That template isn't approved by Meta (any more). Pick another.",
  needs_more: "That template needs more details than a name. Send it from WhatsApp instead.",
};

/** T67: restart a WhatsApp chat after the 24-hour window with an approved template. */
export async function sendTemplateAction(
  _prev: DecisionFormState,
  formData: FormData,
): Promise<DecisionFormState> {
  const parsed = z
    .object({ itemId: z.uuid(), templateId: z.string().min(1).max(100) })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Pick a template." };
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const db = getServiceClient();
  let result;
  try {
    result = await writeTemplateReply(
      { db, social: getSocialProvider() },
      { tenantId: tenant.id, userId: tenant.userId, ...parsed.data },
    );
  } catch {
    return { error: "Couldn't reach WhatsApp just now. Try again in a minute." };
  }
  if (!result.ok) return { error: TEMPLATE_ERRORS[result.error] };
  after(() => sendApprovedReplyAfterUndoWindow(db, parsed.data.itemId));
  return { approved: { at: new Date().toISOString() } };
}

/**
 * "Sending N of M…" (20 Nov): the brand's replies going out spaced, asked for every few seconds
 * by the card while it shows. Null when nothing is queued.
 */
export async function sendingProgressAction(): Promise<SendingProgress | null> {
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return null;
  return loadSendingProgress(getServiceClient(), tenant.id).catch(() => null);
}
