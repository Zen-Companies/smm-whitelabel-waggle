"use server";

import { z } from "zod";
import { decideDraft, undoApprovalAction } from "@/features/approvals";
import { draftPulledItem, redraftPulledItem } from "@/features/catch-up";
import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { recordJourney } from "@/lib/journey";
import { markOnboardingDone } from "@/lib/setup/onboarding";
import { getServiceClient } from "@/lib/supabase/service";
import { answerWaitingMessage } from "./actions";
import { saveChatFact, saveChatHours } from "./chat-actions";

/**
 * The catch-up chat's fact editors (board "Answering chat round 2", approved 2 Dec): hours,
 * address, contact or prices are saved as that business fact (as setup step 3 saves them, so
 * "What I know" shows them), then Waggle writes this message's reply from it.
 */
export async function teachFactAnswer(input: {
  itemId: string;
  field: "hours" | "address" | "contact" | "price";
  entryId: string | null;
  value?: string;
  days?: { day: string; open: string; close: string }[];
}): Promise<ReplyResult & { saved?: { id: string; value: string } }> {
  const id = z.uuid().safeParse(input.itemId);
  if (!id.success) return { error: "Something went wrong. Please reload." };
  const saved =
    input.field === "hours"
      ? await saveChatHours({ days: input.days ?? [], entryId: input.entryId })
      : await saveChatFact({
          field: input.field,
          value: input.value ?? "",
          entryId: input.entryId,
        });
  if (saved.error) return { error: saved.error };
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  await recordJourney(getServiceClient(), {
    userId: tenant.userId,
    tenantId: tenant.id,
    step: "answer_taught",
    details: { field: input.field },
  });
  const out = await redraftPulledItem(id.data);
  const fact = saved.id && saved.value ? { id: saved.id, value: saved.value } : undefined;
  if (out.outcome === "queued") return { writing: true, saved: fact };
  if (out.outcome !== "drafted") return { needsYou: true, saved: fact };
  const { data: draft } = await getServiceClient()
    .from("drafts")
    .select("id, body, needs_human")
    .eq("item_id", id.data)
    .eq("tenant_id", tenant.id)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!draft || draft.needs_human) return { needsYou: true, saved: fact };
  return { reply: { draftId: draft.id, body: draft.body }, saved: fact };
}

/** "What I know" in the catch-up chat: a fact fixed before answering (no reply to write). */
export async function saveKnownFact(input: {
  field: "hours" | "address" | "contact" | "price";
  entryId: string | null;
  value?: string;
  days?: { day: string; open: string; close: string }[];
}): Promise<{ error?: string; line?: string; id?: string; value?: string }> {
  return input.field === "hours"
    ? saveChatHours({ days: input.days ?? [], entryId: input.entryId })
    : saveChatFact({ field: input.field, value: input.value ?? "", entryId: input.entryId });
}

// Answering what's waiting, one at a time (board "The whole Free flow", approved 1 Dec). Every
// send goes through the normal approval (decideDraft: policy, undo window, idempotency key).

export type AnswerResult =
  | { ok: true }
  | {
      error: string;
      /** The DM's 24 hours ran out, or it was answered elsewhere. */ gone?: boolean;
    };

const sendSchema = z.object({
  itemId: z.uuid(),
  draftId: z.uuid(),
  body: z.string().trim().max(2000).optional(),
});

/** Send (or Edit then send) one reply. */
export async function sendAnswer(input: {
  itemId: string;
  draftId: string;
  body?: string;
}): Promise<AnswerResult> {
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success) return { error: "Something went wrong. Please reload." };
  const fd = new FormData();
  fd.set("intent", "approve");
  fd.set("itemId", parsed.data.itemId);
  fd.set("draftId", parsed.data.draftId);
  if (parsed.data.body) fd.set("body", parsed.data.body);
  const r = await decideDraft({}, fd);
  if (r.error) return { error: r.error, gone: true };
  // A reply sent is the owner's first win: through onboarding (owner, 7 Dec).
  const tenant = await getTenantFor("replies.approve");
  if (tenant) {
    await markOnboardingDone(getServiceClient(), {
      tenantId: tenant.id,
      how: "first_win",
      userId: tenant.userId,
    }).catch(() => false);
  }
  return { ok: true };
}

/** Undo within the 8 seconds (board "The Free flow", 6): the reply goes back to waiting. */
export async function undoAnswer(input: {
  itemId: string;
  draftId: string;
}): Promise<AnswerResult> {
  const parsed = sendSchema.pick({ itemId: true, draftId: true }).safeParse(input);
  if (!parsed.success) return { error: "Something went wrong. Please reload." };
  const fd = new FormData();
  fd.set("itemId", parsed.data.itemId);
  fd.set("draftId", parsed.data.draftId);
  const r = await undoApprovalAction({}, fd);
  return r.error ? { error: r.error } : { ok: true };
}

export type ReplyResult =
  | { reply: { draftId: string; body: string } }
  | { error: string }
  | { writing: true }
  | { needsYou: true };

/**
 * Where a message's reply is now (QA, 2 Dec): while the background job is still writing it (a slow
 * model went past the chat's wait), the chat asks again every few seconds until it's there.
 */
export async function checkReply(itemId: string): Promise<ReplyResult> {
  const id = z.uuid().safeParse(itemId);
  if (!id.success) return { error: "Something went wrong. Please reload." };
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const db = getServiceClient();
  const { data: item } = await db
    .from("inbound_items")
    .select("status")
    .eq("id", id.data)
    .eq("tenant_id", tenant.id)
    .maybeSingle();
  if (!item) return { error: "This message is no longer here." };
  if (item.status === "classified" || item.status === "drafted") return { writing: true };
  if (item.status === "awaiting_draft") return writeAnswer(id.data);
  if (item.status === "escalated") return { needsYou: true };
  if (item.status !== "awaiting_approval") return { error: "This message was already handled." };
  const { data: draft } = await db
    .from("drafts")
    .select("id, body, needs_human")
    .eq("item_id", id.data)
    .eq("tenant_id", tenant.id)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!draft || draft.needs_human) return { needsYou: true };
  return { reply: { draftId: draft.id, body: draft.body } };
}

/** A pulled message without a reply yet: Waggle writes it now (the plan's limits apply). */
export async function writeAnswer(itemId: string): Promise<ReplyResult> {
  const id = z.uuid().safeParse(itemId);
  if (!id.success) return { error: "Something went wrong. Please reload." };
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const out = await draftPulledItem(id.data);
  if (out.outcome === "queued") return { writing: true };
  if (out.outcome !== "drafted") return { needsYou: true };
  const { data: draft } = await getServiceClient()
    .from("drafts")
    .select("id, body, needs_human")
    .eq("item_id", id.data)
    .eq("tenant_id", tenant.id)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!draft || draft.needs_human) return { needsYou: true };
  return { reply: { draftId: draft.id, body: draft.body } };
}

/**
 * Combined onboarding, part 2 (Walter's 6a "Write again"): this message's reply written again
 * through the draft pipeline (redraftNow: the pending draft is superseded, the draft and policy
 * steps run again, same AI cap and reply limit). Only messages from the 30-day read can be.
 */
export async function writeAgainAnswer(itemId: string): Promise<ReplyResult> {
  const id = z.uuid().safeParse(itemId);
  if (!id.success) return { error: "Something went wrong. Please reload." };
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const out = await redraftPulledItem(id.data);
  if (out.outcome === "queued") return { writing: true };
  if (out.outcome === "not_waiting") return { error: "Waggle can’t write this one again here." };
  if (out.outcome !== "drafted") return { needsYou: true };
  const { data: draft } = await getServiceClient()
    .from("drafts")
    .select("id, body, needs_human")
    .eq("item_id", id.data)
    .eq("tenant_id", tenant.id)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!draft || draft.needs_human) return { needsYou: true };
  return { reply: { draftId: draft.id, body: draft.body } };
}

/**
 * Waggle didn't know: the owner's answer is saved to their business info (titled with the
 * customer's question) and Waggle writes the reply from it.
 */
export async function teachAnswer(input: { itemId: string; facts: string }): Promise<ReplyResult> {
  const r = await answerWaitingMessage(input);
  // Saved, but no reply came of it: the chat asks for a bit more in place (Free has no Inbox to
  // send them to, approved 2 Dec).
  if (r.error?.startsWith("Saved to your business info")) return { needsYou: true };
  if (r.error) return { error: r.error };
  const tenant = await getTenantFor("replies.approve");
  if (tenant) {
    await recordJourney(getServiceClient(), {
      userId: tenant.userId,
      tenantId: tenant.id,
      step: "answer_taught",
    });
  }
  if (r.reply) return { reply: r.reply };
  if (r.queued) return { writing: true };
  return { needsYou: true };
}

const STEPS = ["missed_viewed", "answer_started", "answers_done", "chip_tapped"] as const;

/** The answering screen's steps (journey_steps), never failing the screen. */
export async function recordAnswerStep(
  step: (typeof STEPS)[number],
  details: Record<string, string | number | boolean | null> = {},
): Promise<void> {
  if (!(STEPS as readonly string[]).includes(step)) return;
  const tenant = await getTenantFor("inbox.read");
  if (!tenant) return;
  await recordJourney(getServiceClient(), {
    userId: tenant.userId,
    organizationId: tenant.organizationId,
    tenantId: tenant.id,
    step,
    details: Object.fromEntries(
      Object.entries(details)
        .slice(0, 8)
        .map(([k, v]) => [k.slice(0, 30), typeof v === "string" ? v.slice(0, 60) : v]),
    ),
  });
}
