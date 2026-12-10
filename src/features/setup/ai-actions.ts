"use server";

import * as Sentry from "@sentry/nextjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  confirmItems,
  discardItem,
  editItem,
  PASTE_MAX,
  parsePaste,
  PRICE_MAX,
  saveVoiceProfile,
  stagePaste,
} from "@/features/ai-setup";
import { redraftAfterAnswerChange } from "@/features/catch-up";
import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import { BUSINESS_PROFILE_MAX } from "@/lib/classifier/business-context";
import type { Json } from "@/lib/supabase/database.types";
import { getServiceClient } from "@/lib/supabase/service";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import {
  voiceExampleSchema,
  voiceProfileSchema,
  VOICE_EXAMPLES_MAX,
  VOICE_TONE_MAX,
} from "@/lib/voice";
import { isTeachWay, kindForType } from "./ai-flow";
import { chatSavedOf } from "./chat";
import { kindFromProfile, profileText } from "./starter";

// Set up with your AI (board approved 30 Nov): the choice, the review and the paste. Every action
// checks the role first (owners and admins: brand.settings), writes with the service role after,
// and audits what the owner did (rule 11). Ids and counts only in audit rows, never text.

/**
 * "Now teach Waggle your answers. How?", and Teach Waggle, Business info's "Set up with your AI"
 * (9 Dec, `from=teach`). Choosing the AI (again) opens its setup until the next review, so what
 * the AI adds waits to be checked.
 */
export async function chooseTeachWay(formData: FormData): Promise<void> {
  const way = formData.get("way");
  if (!isTeachWay(way)) redirect("/setup");
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) redirect("/today");
  const from = formData.get("from") === "teach" ? "teach" : "setup";
  const db = getServiceClient();
  await db
    .from("tenants")
    .update({
      teach_way: way,
      ...(way === "ai"
        ? { ai_setup_started_at: new Date().toISOString(), ai_setup_reviewed_at: null }
        : {}),
    })
    .eq("id", tenant.id);
  await writeAudit(db, {
    tenantId: tenant.id,
    action: "setup_teach_way_chosen",
    actor: tenant.userId,
    details: { way, from, ...(formData.get("then") === "paste" ? { then: "paste" } : {}) },
  });
  // "Don't want to connect? Copy a prompt into any AI instead." (board RAiCard, 10 Dec).
  const paste = way === "ai" && formData.get("then") === "paste";
  redirect(
    way === "ai" ? (paste ? "/setup?screen=ai-paste" : "/setup?screen=ai") : "/setup?screen=missed",
  );
}

const editSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(200).optional(),
  content: z.string().trim().max(2000).optional(),
  price: z.string().trim().max(PRICE_MAX).nullable().optional(),
  examples: z.array(voiceExampleSchema).max(VOICE_EXAMPLES_MAX).optional(),
});

/** Edit one item on the review screen (still to check). */
export async function editSetupItem(input: unknown): Promise<{ error?: string }> {
  const parsed = editSchema.safeParse(input);
  if (!parsed.success) return { error: "Check what you typed and try again." };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const { id, ...rest } = parsed.data;
  const ok = await editItem(getServiceClient(), {
    tenantId: tenant.id,
    actor: tenant.userId,
    id,
    ...rest,
    price: rest.price === undefined ? undefined : rest.price || null,
  });
  return ok ? {} : { error: "This was already checked or removed. Reload the page." };
}

/** Remove one item the owner doesn't want. */
export async function removeSetupItem(input: unknown): Promise<{ error?: string }> {
  const parsed = z.object({ id: z.uuid() }).safeParse(input);
  if (!parsed.success) return { error: "Something went wrong. Please reload." };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const ok = await discardItem(getServiceClient(), {
    tenantId: tenant.id,
    actor: tenant.userId,
    id: parsed.data.id,
  });
  return ok ? {} : { error: "This was already checked or removed. Reload the page." };
}

const confirmSchema = z.object({
  itemIds: z.array(z.uuid()).min(1).max(200),
  pricesTicked: z.array(z.uuid()).max(200),
});

/**
 * "Looks right": the items shown move into business info and the voice profile. The business
 * kind follows what the AI said; step 3's conversation then skips what's already answered.
 */
export async function confirmAiSetup(
  input: unknown,
): Promise<{ error?: string; next?: string; unticked?: string[] }> {
  const parsed = confirmSchema.safeParse(input);
  if (!parsed.success) return { error: "Something went wrong. Please reload." };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const db = getServiceClient();
  const r = await confirmItems(db, {
    tenantId: tenant.id,
    actor: tenant.userId,
    itemIds: parsed.data.itemIds,
    pricesTicked: parsed.data.pricesTicked,
  });
  if (!r.ok) {
    if (r.error === "prices") return { error: "Confirm each price first.", unticked: r.unticked };
    if (r.error === "changed")
      return { error: "Something changed while you looked. Reload the page." };
    return { error: "There's nothing to check yet." };
  }

  const { data: t } = await db
    .from("tenants")
    .select("business_profile, setup_chat, setup_done_at, onboarding_done_at")
    .eq("id", tenant.id)
    .single();
  const saved = chatSavedOf(t?.setup_chat);
  let next = saved;
  if (r.type) {
    const { kind, words } = kindForType(r.type);
    const before = t?.business_profile ?? "";
    const rest = kindFromProfile(before) ? before.split("\n").slice(1).join("\n") : before;
    await db
      .from("tenants")
      .update({ business_profile: profileText(kind, rest, BUSINESS_PROFILE_MAX, words) })
      .eq("id", tenant.id);
    next = { ...next, kind, kindWords: words };
  }
  // Step 3's conversation: the facts are checked here, nothing left to ask about them.
  if (!t?.setup_done_at) next = { ...next, facts: "ok", toAsk: next.toAsk ?? [] };
  await db
    .from("tenants")
    .update({ setup_chat: next as Json })
    .eq("id", tenant.id);

  // Replies Waggle couldn't write (or wrote without these answers) are written again.
  try {
    await redraftAfterAnswerChange(db, {
      tenantId: tenant.id,
      kbEntryId: null,
      actor: tenant.userId,
    });
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId: tenant.id, step: "ai_setup_confirm" } });
  }
  // Walter's combined onboarding (QUIET_PATH_ENABLED): the AI way starts on Business info and goes
  // back there; setup's "what you missed" is only for the old flow.
  const backToTeach = !!t?.setup_done_at || (quietPathEnabled() && !!t?.onboarding_done_at);
  return { next: backToTeach ? "/teach/business-info" : "/setup?screen=missed" };
}

/** "Can't connect your AI?": the pasted answer, read without any AI call, as "to check". */
export async function pasteSetup(input: unknown): Promise<{ error?: string; saved?: number }> {
  const parsed = z.object({ text: z.string().max(PASTE_MAX) }).safeParse(input);
  if (!parsed.success) return { error: "That's too long to read. Paste only your AI's answer." };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const read = parsePaste(parsed.data.text);
  if (read.empty) {
    return {
      error:
        "Waggle couldn't find anything to read in that. Paste your AI's whole answer, in the format the prompt asks for.",
    };
  }
  const db = getServiceClient();
  const { saved } = await stagePaste(
    db,
    {
      tenantId: tenant.id,
      actor: tenant.userId,
      source: "paste",
      clientName: null,
    },
    read,
  );
  await writeAudit(db, {
    tenantId: tenant.id,
    action: "setup_pasted",
    actor: tenant.userId,
    details: {
      saved,
      fields: Object.keys(read.business).length,
      offers: read.offers.length,
      answers: read.answers.length,
      voice: !!read.voice,
    },
  });
  return { saved };
}

/** Teach Waggle → Your voice: the owner's own edit, live at once. */
export async function saveVoice(input: unknown): Promise<{ error?: string }> {
  const parsed = voiceProfileSchema.safeParse(input);
  if (!parsed.success) {
    return {
      error: `Describe your tone (up to ${VOICE_TONE_MAX} characters) and give 3 to ${VOICE_EXAMPLES_MAX} example replies.`,
    };
  }
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  await saveVoiceProfile(getServiceClient(), {
    tenantId: tenant.id,
    actor: tenant.userId,
    voice: parsed.data,
    via: "teach",
  });
  return {};
}
