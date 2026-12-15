"use server";

import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  connectAccount,
  isFinishPlatform,
  sendFinishLink,
  type SendFinishLinkResult,
} from "@/features/accounts";
import { sendAllReadyAction, updateAutonomyMode } from "@/features/approvals";
import { orgOnFree, planAllowsAutoReply, WELCOME_HREF } from "@/features/billing";
import { redraftPulledItem } from "@/features/catch-up";
import { addAnswerNow } from "@/features/knowledge-base";
import { can } from "@/features/orgs";
import {
  type CurrentTenant,
  ensureZernioProfile,
  getOpenOrg,
  getTenantFor,
  NOT_ALLOWED,
  openBrand,
} from "@/features/tenants";
import { ASK_FIRST_IDS, CUSTOM_MAX, isCustomTopic, withAskFirstFloor } from "@/lib/ask-first";
import { markOnboardingDone } from "@/lib/setup/onboarding";
import { writeAudit } from "@/lib/audit";
import { markSetupPassed } from "@/lib/setup/passed";
import { getSocialProvider } from "@/lib/social";
import { createServerSupabase, getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { PENDING_BRAND_NAME } from "./brand-name";
import { isSetupScreen, type SetupScreen } from "./flow";
import { chatSavedOf } from "./chat";
import { storedProfile } from "./profile";
import { kindFromProfile } from "./starter";
import { skipAnswersDefaults } from "./story";

// Setup, Walter's flow (approved 20 Nov). Every action checks the role first (an action is
// reachable without its button), writes with the service role where owners have no grant, and
// audits what the owner did (rule 11).

/** Remembers the screen the owner is on, so reopening setup lands there (audited when it moves). */
async function saveScreen(tenantId: string, userId: string, screen: SetupScreen): Promise<void> {
  const db = getServiceClient();
  const { data: t } = await db.from("tenants").select("setup_screen").eq("id", tenantId).single();
  if (t?.setup_screen === screen) return;
  const { error } = await db.from("tenants").update({ setup_screen: screen }).eq("id", tenantId);
  if (error) return;
  await writeAudit(db, {
    tenantId,
    action: "setup_screen_saved",
    actor: userId,
    details: { screen, from: t?.setup_screen ?? null },
  });
}

/** Next and Back between setup screens: remember where, then open it. */
export async function goToSetupScreen(formData: FormData): Promise<void> {
  const screen = formData.get("screen");
  if (!isSetupScreen(screen)) redirect("/setup");
  const tenant = await getTenantFor("brand.settings");
  if (tenant) await saveScreen(tenant.id, tenant.userId, screen);
  redirect(`/setup?screen=${screen}`);
}

/** Step 2's in-place Next and Back: remember the screen, nothing else (the page already moved). */
export async function saveSetupScreen(screen: unknown): Promise<void> {
  if (!isSetupScreen(screen)) return;
  const tenant = await getTenantFor("brand.settings");
  if (tenant) await saveScreen(tenant.id, tenant.userId, screen);
}

/**
 * The organization's first business, made on the first Connect (or "Set up with your AI anyway"):
 * "My business", named later. Returns its id, or null when the organization already has one.
 */
async function makeFirstBrand(opts: { zernio: boolean }): Promise<string | null> {
  const [user, org] = await Promise.all([getCurrentUser(), getOpenOrg()]);
  if (!org || !can(org.role, "brands.add")) redirect("/connect");
  const supabase = await createServerSupabase();
  const { data: brands } = await supabase
    .from("tenants")
    .select("id")
    .eq("organization_id", org.id)
    .limit(1);
  if (brands?.length) return null;
  const db = getServiceClient();
  const { data, error } = await db.rpc("create_brand_in_org", {
    p_org: org.id,
    p_actor: user.id,
    p_name: PENDING_BRAND_NAME,
  });
  const tenantId = data?.[0]?.tenant_id;
  if (error || !tenantId) {
    Sentry.captureException(error ?? new Error("create_brand returned nothing"));
    redirect("/connect?connect_error=unavailable");
  }
  await db.from("tenants").update({ name_pending: true }).eq("id", tenantId);
  await writeAudit(db, {
    tenantId,
    action: "brand_created_for_connect",
    actor: user.id,
    details: { organizationId: org.id, ...(opts.zernio ? {} : { for: "ai_setup" }) },
  });
  if (opts.zernio) {
    try {
      await ensureZernioProfile({ db, social: getSocialProvider }, tenantId);
    } catch (e) {
      // connectAccount links the profile again.
      Sentry.captureException(e, { extra: { tenantId } });
    }
  }
  await openBrand(tenantId);
  return tenantId;
}

/**
 * "Do it on my computer" in Before you connect (board "Connect friction", approved 15 Dec): the
 * 9 Dec finish-on-computer email, before any try. An organization with no business yet gets it
 * first (as the first Connect does), since the link belongs to a business.
 */
export async function sendFinishLinkFromConnect(platform: unknown): Promise<SendFinishLinkResult> {
  if (!isFinishPlatform(platform)) return { ok: false, error: "failed" };
  await makeFirstBrand({ zernio: true });
  return sendFinishLink({ platform, attemptId: null });
}

/**
 * Try it first (board approved 15 Dec): the organization's business, made quietly with no Zernio
 * profile (that comes at the first real connect). Nothing when it has one already.
 */
export async function makeBrandForTry(): Promise<void> {
  await makeFirstBrand({ zernio: false });
}

/**
 * Step 1 on /connect for an organization with no business yet: make it (named later, from the
 * connected profile or by the owner: decision 6), open it, then the usual connect.
 */
export async function connectFirstAccount(formData: FormData): Promise<void> {
  await makeFirstBrand({ zernio: true });
  formData.set("back", "/connect");
  await connectAccount(formData);
}

/**
 * "Set up with your AI anyway" (approved 30 Nov) from Connect, when connecting was skipped or
 * failed: the business is made if there's none yet (its Zernio profile waits for the first
 * connect), then the choice.
 */
export async function setUpWithAiAnyway(): Promise<void> {
  await makeFirstBrand({ zernio: false });
  redirect("/setup?screen=teach");
}

export interface SendState {
  error?: string;
  sent?: number;
  skipped?: number;
}

const pairSchema = z
  .array(z.string().regex(/^[0-9a-f-]{36}:[0-9a-f-]{36}$/i))
  .min(1)
  .max(200);

/**
 * "Send N replies" (decision 8): each goes through the normal approval (policy, idempotency key,
 * undo window, 25 s spacing per account) via the Inbox's Send all, 50 at a time. Returns at once;
 * the replies go out in the background and the next screen follows them.
 */
export async function sendSetupReplies(input: {
  pairs: string[];
  next: string | null;
}): Promise<SendState> {
  const parsed = pairSchema.safeParse(input.pairs);
  if (!parsed.success) return { error: "Something went wrong. Please reload." };
  const tenant = await getTenantFor("replies.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  let sent = 0;
  let skipped = 0;
  for (let i = 0; i < parsed.data.length; i += 50) {
    const fd = new FormData();
    for (const pair of parsed.data.slice(i, i + 50)) fd.append("pair", pair);
    const r = await sendAllReadyAction({}, fd);
    if (r.error) return { error: r.error, sent, skipped };
    sent += r.sent ?? 0;
    skipped += r.skipped ?? 0;
  }
  await writeAudit(getServiceClient(), {
    tenantId: tenant.id,
    action: "setup_replies_sent",
    actor: tenant.userId,
    details: { sent, skipped },
  });
  if (isSetupScreen(input.next) && can(tenant.role, "brand.settings")) {
    await saveScreen(tenant.id, tenant.userId, input.next);
  }
  revalidatePath("/setup");
  return { sent, skipped };
}

export interface AnswerWaitingState {
  error?: string;
  /** Waggle's new reply, saved as a draft (sent from here or the Inbox). */
  reply?: { draftId: string; body: string };
  /** Still being written: it shows up in the Inbox in a minute. */
  queued?: boolean;
  /** Waggle still couldn't answer from what was typed. */
  stillNeedsYou?: boolean;
}

const answerSchema = z.object({
  itemId: z.uuid(),
  facts: z.string().trim().min(1, "Type the answer first.").max(2000, "Keep it shorter."),
});

/**
 * 3.3 "customers still waiting": the owner types the facts; they're saved as business info
 * (titled with the customer's question) and Waggle writes the reply now, as a draft.
 */
export async function answerWaitingMessage(input: {
  itemId: string;
  facts: string;
}): Promise<AnswerWaitingState> {
  const parsed = answerSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const db = getServiceClient();
  const { data: item } = await db
    .from("inbound_items")
    .select("id, text, status")
    .eq("id", parsed.data.itemId)
    .eq("tenant_id", tenant.id)
    .maybeSingle();
  // Still waiting in any way (handed over, a reply waiting, or held undrafted): it can be answered
  // (QA, 2 Dec). Only a sent or closed message is "already handled".
  if (!item || !["escalated", "awaiting_approval", "awaiting_draft"].includes(item.status)) {
    return { error: "This message was already handled." };
  }
  const saved = await addAnswerNow(
    {
      question: item.text.replace(/\s+/g, " ").trim() || "Customer question",
      answer: parsed.data.facts,
    },
    { sameQuestion: "append" },
  );
  if ("error" in saved) return { error: saved.error };
  const outcome = await redraftPulledItem(item.id);
  if (outcome.outcome === "queued") return { queued: true };
  if (outcome.outcome !== "drafted") {
    return {
      error:
        "Saved to your business info, but Waggle couldn’t write the reply. Try it in your Inbox.",
    };
  }
  const { data: draft } = await db
    .from("drafts")
    .select("id, body, needs_human")
    .eq("item_id", item.id)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!draft || draft.needs_human) return { stillNeedsYou: true };
  return { reply: { draftId: draft.id, body: draft.body } };
}

/** "Skip, I'll answer it myself" and "Skip all": the messages stay in the Inbox (audited). */
export async function skipWaitingMessages(input: { itemIds: string[] }): Promise<void> {
  const ids = z.array(z.uuid()).max(500).safeParse(input.itemIds);
  if (!ids.success || ids.data.length === 0) return;
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return;
  await writeAudit(getServiceClient(), {
    tenantId: tenant.id,
    action: "setup_waiting_skipped",
    actor: tenant.userId,
    details: { count: ids.data.length },
  });
}

const finishSchema = z.object({
  // Built-in topics and the owner's own ("custom:…", approved 21 Nov). Refunds and complaints is
  // always on, chosen or not.
  topics: z
    .array(z.union([z.enum(ASK_FIRST_IDS), z.string().refine(isCustomTopic)]))
    .max(ASK_FIRST_IDS.length + CUSTOM_MAX)
    // At most CUSTOM_MAX of the owner's own, as everywhere else they're added.
    .refine((t) => new Set(t.filter(isCustomTopic)).size <= CUSTOM_MAX)
    .transform((t) => [...new Set(["refunds", ...t])]),
  mode: z.enum(["approve", "auto"]),
});

/**
 * 3.4 "Finish setup": saves the Always ask me topics and how replies go out, marks setup done
 * (audited), then the end of setup in its frame (board "Setup, start to finish", 23 Nov), whose
 * "Go to my Inbox" opens the Inbox with the welcome pop-up (/inbox?welcome=1).
 */
export async function finishSetup(formData: FormData): Promise<void> {
  const parsed = finishSchema.safeParse({
    topics: formData.getAll("topic").map(String),
    mode: formData.get("mode") === "auto" ? "auto" : "approve",
  });
  if (!parsed.success) redirect("/setup?screen=chat");
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) redirect("/inbox");
  const { topics: chosen } = parsed.data;
  await finishWith(tenant, {
    mode: parsed.data.mode,
    topicsFor: (kind) => withAskFirstFloor(chosen, kind),
    skipped: false,
  });
  // Finishing setup ends onboarding (staging QA, 10 Dec): without it the onboarding gate sent the
  // end card's "Go to Today" straight back to setup, and a paid owner could never leave.
  await markOnboardingDone(getServiceClient(), {
    tenantId: tenant.id,
    how: "setup_done",
    userId: tenant.userId,
  }).catch((e: unknown) =>
    Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "onboarding_setup_done" } }),
  );
  redirect("/setup?screen=done");
}

/**
 * Step 2's "Skip for now" (23 Nov): finishes setup without step 3, with the safe defaults (Ask me
 * first; the kind's safety floor plus refunds and complaints; none of the owner's own topics).
 * Waggle's drafts stay unsent in the Inbox. Marked in setup_chat so the chat is never shown, and
 * the business-profile AI call is skipped for the brand (profile-run: setup_done_at is set).
 */
export async function skipSetupAnswers(): Promise<void> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) redirect("/inbox");
  await finishWith(tenant, {
    mode: "approve",
    topicsFor: (kind) => skipAnswersDefaults(kind).topics,
    skipped: true,
  });
  await writeAudit(getServiceClient(), {
    tenantId: tenant.id,
    action: "setup_skipped_answers",
    actor: tenant.userId,
    details: { from: "step2" },
  });
  // Skip for now leaves setup for the Inbox: a Finish later (owner, 10 Dec), or the onboarding
  // gate would send them straight back here.
  await markOnboardingDone(getServiceClient(), {
    tenantId: tenant.id,
    how: "finish_later",
    userId: tenant.userId,
  }).catch(() => false);
  redirect(WELCOME_HREF);
}

/**
 * Free flow: setup is done once the first "What you missed" shows (board "The Free flow, screen
 * by screen", approved 2 Dec: no dashboard, so no "Go to dashboard" to finish it). Same safe
 * defaults as Skip for now: every reply waits for the owner's OK. Once per brand; quiet.
 */
export async function finishFreeSetup(): Promise<void> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return;
  const db = getServiceClient();
  const [{ data }, onFree] = await Promise.all([
    db.from("tenants").select("setup_done_at").eq("id", tenant.id).single(),
    orgOnFree(db, tenant.organizationId).catch(() => false),
  ]);
  if (!onFree || data?.setup_done_at) return;
  await finishWith(tenant, {
    mode: "approve",
    topicsFor: (kind) => skipAnswersDefaults(kind).topics,
    skipped: true,
  });
  await writeAudit(db, {
    tenantId: tenant.id,
    action: "setup_skipped_answers",
    actor: tenant.userId,
    details: { from: "free_results" },
  });
  // Stay on the results being looked at (finishWith points setup at its chat, which Free skips).
  await db.from("tenants").update({ setup_screen: "missed" }).eq("id", tenant.id);
}

/**
 * Free flow (board "The whole Free flow", 1 Dec): "Go to Today" after answering what was waiting.
 * On the first visit it finishes setup with the same safe defaults as Skip for now (every reply
 * waits for the owner's OK); after that it just opens Today.
 */
export async function finishFromAnswers(): Promise<void> {
  const tenant = await getTenantFor("brand.settings");
  if (tenant) {
    const { data } = await getServiceClient()
      .from("tenants")
      .select("setup_done_at")
      .eq("id", tenant.id)
      .single();
    if (!data?.setup_done_at) {
      await finishWith(tenant, {
        mode: "approve",
        topicsFor: (kind) => skipAnswersDefaults(kind).topics,
        skipped: true,
      });
      await writeAudit(getServiceClient(), {
        tenantId: tenant.id,
        action: "setup_skipped_answers",
        actor: tenant.userId,
        details: { from: "answered_missed" },
      });
    }
  }
  redirect("/today");
}

/** Saves the topics and how replies go out, marks setup done (audited), once per brand. */
async function finishWith(
  tenant: CurrentTenant,
  input: {
    mode: "approve" | "auto";
    topicsFor: (kind: string | null) => string[];
    skipped: boolean;
  },
): Promise<void> {
  const db = getServiceClient();
  // Free approves every reply (19 Nov): Reply on its own opens the Solo offer instead.
  const mode =
    input.mode === "auto" && (await planAllowsAutoReply(db, tenant.id)) ? "auto" : "approve";

  const { data: before } = await db
    .from("tenants")
    .select("ask_first_topics, setup_done_at, business_profile, ai_profile, setup_chat")
    .eq("id", tenant.id)
    .single();
  // The safety floor for the kind (board "Step 3 is a conversation with Waggle", 23 Nov): code,
  // never removed, whatever was ticked.
  const kind =
    kindFromProfile(before?.business_profile ?? "")?.key ??
    storedProfile(before?.ai_profile)?.kind ??
    null;
  const topics = input.topicsFor(kind);
  await db
    .from("tenants")
    .update({
      ask_first_topics: topics,
      setup_screen: "chat",
      setup_chat: {
        ...chatSavedOf(before?.setup_chat),
        mode,
        ...(input.skipped ? { topics, skippedAnswers: true as const } : {}),
      },
      ...(before?.setup_done_at ? {} : { setup_done_at: new Date().toISOString() }),
    })
    .eq("id", tenant.id);
  const was = [...(before?.ask_first_topics ?? [])].sort().join(",");
  if (was !== [...topics].sort().join(",")) {
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "ask_first_topics_changed",
      actor: tenant.userId,
      details: { from: before?.ask_first_topics ?? [], to: topics },
    });
  }
  const fd = new FormData();
  fd.set("category", "faq");
  fd.set("mode", mode);
  await updateAutonomyMode({}, fd);
  await writeAudit(db, {
    tenantId: tenant.id,
    action: "setup_replies_chosen",
    actor: tenant.userId,
    details: { category: "faq", mode },
  });
  if (!before?.setup_done_at) {
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "setup_finished",
      actor: tenant.userId,
      details: { topics: topics.length, mode, skipped: input.skipped },
    });
  }
  await markSetupPassed(db, {
    tenantId: tenant.id,
    how: input.skipped ? "skipped" : "finished",
    userId: tenant.userId,
  });
  revalidatePath("/", "layout");
}
