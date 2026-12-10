"use server";

import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";
import { buildFlow, parseFlowForm } from "./chat-flow";
import { chatLink, LINK_PLATFORMS, linkCode, pageHandle } from "./links";
import { parseCommentDmForm } from "./comment-dm";
import { parseSequenceForm, toSequenceSteps } from "./sequence";
import { parseFollowupForm } from "./quiet-leads";
import { saveFollowups } from "./quiet-leads-store";
import { planAllowsFollowUps, upgradeLine } from "@/features/billing";
import { automationsPaused, clearHolds, heldIds, holdWhilePaused } from "./holds-store";
import { dropsPublicReply, PUBLIC_REPLY_STAYS } from "./public-reply";
import { wordTakenBy, wordTakenLine } from "./word-clash";

export type AutomationFormState = { error?: string; field?: string; savedAt?: number };

const UNAVAILABLE = "That couldn't be saved right now. Try again in a moment.";

/**
 * Create or edit a comment-to-DM automation (T77a). It answers comments on its own, so only
 * people who can change the brand's settings may set one up (owner, admin).
 */
export async function saveCommentDm(
  _prev: AutomationFormState,
  formData: FormData,
): Promise<AutomationFormState> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  if (!tenant.zernioProfileId) return { error: "Connect an account first." };
  const parsed = parseCommentDmForm(formData);
  if (!parsed.ok) return { error: parsed.error, field: parsed.field };

  const db = getServiceClient();
  // The account must be this brand's own (Zernio accepts any account of the team).
  const { data: account } = await db
    .from("social_accounts")
    .select("id")
    .eq("tenant_id", tenant.id)
    .eq("zernio_account_id", parsed.value.accountId)
    .eq("status", "active")
    .maybeSingle();
  if (!account)
    return { error: "Pick one of this brand's connected accounts.", field: "accountId" };

  const id = String(formData.get("id") ?? "") || null;
  const turnOn = formData.get("intent") !== "draft";
  // Automations paused: it's saved off and held, and comes on with the rest (staging QA, 10 Dec).
  const held = turnOn && (await automationsPaused(db, tenant.id).catch(() => false));
  let savedId = id;
  try {
    // Zernio can't take a public reply off a saved automation (staging QA, 10 Dec).
    if (id) {
      const saved = (await listOwned(tenant.zernioProfileId)).find((a) => a.id === id);
      if (dropsPublicReply(saved, parsed.value)) {
        return { error: PUBLIC_REPLY_STAYS, field: "commentReply" };
      }
    }
    // Decision 7: two all-posts automations on one account can't share a word.
    if (turnOn) {
      const list = await getSocialProvider().listCommentAutomations({
        profileId: tenant.zernioProfileId,
        signal: AbortSignal.timeout(10_000),
      });
      const self = id ? list.find((a) => a.id === id) : undefined;
      const taken = wordTakenBy(
        {
          words: parsed.value.keywords,
          accountId: parsed.value.accountId,
          trigger: self?.trigger ?? parsed.value.trigger,
          platformPostId: self?.platformPostId ?? parsed.value.platformPostId ?? null,
          selfIds: id ? [id] : [],
        },
        list,
        await heldIds(db, tenant.id),
      );
      if (taken) return { error: wordTakenLine(taken), field: "keywords" };
    }
    if (id) {
      await getSocialProvider().updateCommentAutomation({
        id,
        automation: parsed.value,
        isActive: turnOn && !held,
        signal: AbortSignal.timeout(15_000),
      });
    } else {
      ({ id: savedId } = await getSocialProvider().createCommentAutomation({
        profileId: tenant.zernioProfileId,
        automation: parsed.value,
        isActive: turnOn && !held,
        signal: AbortSignal.timeout(15_000),
      }));
    }
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "saveCommentDm" } });
    return { error: UNAVAILABLE };
  }
  // The owner's choice wins over a pause Waggle made (part 3).
  if (id) await clearHolds(db, tenant.id, { kind: "comment", id });
  if (held && savedId) {
    await holdWhilePaused(db, {
      tenantId: tenant.id,
      item: { kind: "comment", id: savedId },
      actor: tenant.userId,
    });
  }
  await writeAudit(db, {
    tenantId: tenant.id,
    action: id ? "automation_updated" : "automation_created",
    actor: tenant.userId,
    details: { kind: "comment_dm", active: turnOn, keywords: parsed.value.keywords.length },
  });
  revalidatePath("/teach/automations", "layout");
  return { savedAt: Date.now() };
}

const toggleSchema = z.object({ id: z.string().min(1), on: z.enum(["yes", "no"]) });

/** Turn an automation on or off. */
export async function toggleCommentDm(
  _prev: AutomationFormState,
  formData: FormData,
): Promise<AutomationFormState> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const parsed = toggleSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Something went wrong. Reload the page." };
  // Zernio unreachable: the usual line, not a raw error (staging QA, 10 Dec).
  let list: Awaited<ReturnType<typeof listOwned>>;
  try {
    list = await listOwned(tenant.zernioProfileId);
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "toggleCommentDm" } });
    return { error: UNAVAILABLE };
  }
  const self = list.find((a) => a.id === parsed.data.id);
  if (!self) return { error: "Something went wrong. Reload the page." };
  const db = getServiceClient();
  if (parsed.data.on === "yes") {
    const taken = wordTakenBy(
      {
        words: self.keywords,
        accountId: self.accountId,
        trigger: self.trigger,
        platformPostId: self.platformPostId,
        selfIds: [self.id],
      },
      list,
      await heldIds(db, tenant.id),
    );
    if (taken) return { error: wordTakenLine(taken) };
  }
  const held =
    parsed.data.on === "yes" && (await automationsPaused(db, tenant.id).catch(() => false));
  try {
    if (!held) {
      await getSocialProvider().updateCommentAutomation({
        id: parsed.data.id,
        isActive: parsed.data.on === "yes",
        signal: AbortSignal.timeout(15_000),
      });
    }
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "toggleCommentDm" } });
    return { error: UNAVAILABLE };
  }
  await clearHolds(db, tenant.id, { kind: "comment", id: parsed.data.id });
  if (held) {
    await holdWhilePaused(db, {
      tenantId: tenant.id,
      item: { kind: "comment", id: parsed.data.id },
      actor: tenant.userId,
    });
  }
  await writeAudit(db, {
    tenantId: tenant.id,
    action: parsed.data.on === "yes" ? "automation_turned_on" : "automation_turned_off",
    actor: tenant.userId,
    details: { kind: "comment_dm", automationId: parsed.data.id },
  });
  revalidatePath("/teach/automations", "layout");
  return { savedAt: Date.now() };
}

/** Delete an automation for good. */
export async function deleteCommentDm(
  _prev: AutomationFormState,
  formData: FormData,
): Promise<AutomationFormState> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const id = String(formData.get("id") ?? "");
  if (!id || !(await ownsAutomation(tenant.zernioProfileId, id))) {
    return { error: "Something went wrong. Reload the page." };
  }
  try {
    await getSocialProvider().deleteCommentAutomation({ id, signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "deleteCommentDm" } });
    return { error: UNAVAILABLE };
  }
  await clearHolds(getServiceClient(), tenant.id, { kind: "comment", id });
  await writeAudit(getServiceClient(), {
    tenantId: tenant.id,
    action: "automation_deleted",
    actor: tenant.userId,
    details: { kind: "comment_dm", automationId: id },
  });
  revalidatePath("/teach/automations", "layout");
  return { savedAt: Date.now() };
}

/** Zernio ids aren't scoped to a brand: only act on one listed under this brand's profile. */
async function ownsAutomation(profileId: string | null, id: string): Promise<boolean> {
  return (await listOwned(profileId)).some((a) => a.id === id);
}

/** The brand's comment automations (none without a profile). */
async function listOwned(profileId: string | null) {
  if (!profileId) return [];
  return getSocialProvider().listCommentAutomations({
    profileId,
    signal: AbortSignal.timeout(10_000),
  });
}

/**
 * Create a chat flow (T77b): saved as a draft, then turned on unless the owner chose "Save as
 * draft". Owner/admin only, like every automation.
 */
export async function saveFlow(
  _prev: AutomationFormState,
  formData: FormData,
): Promise<AutomationFormState> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  if (!tenant.zernioProfileId) return { error: "Connect an account first." };
  const parsed = parseFlowForm(formData);
  if (!parsed.ok) return { error: parsed.error, field: parsed.field };
  const db = getServiceClient();
  const { data: account } = await db
    .from("social_accounts")
    .select("id, username")
    .eq("tenant_id", tenant.id)
    .eq("zernio_account_id", parsed.value.accountId)
    .eq("platform", parsed.value.platform)
    .eq("status", "active")
    .maybeSingle();
  if (!account)
    return { error: "Pick one of this brand's connected accounts.", field: "accountId" };
  // T77d: a link flow starts on its ig.me / m.me link code instead of words.
  let link: { code: string; url: string } | null = null;
  if (formData.has("linkCode")) {
    const code = linkCode(String(formData.get("linkCode") ?? ""));
    if (!code)
      return { error: "Give the link a code: letters, numbers and dashes.", field: "linkCode" };
    if (!LINK_PLATFORMS.has(parsed.value.platform)) {
      return { error: "Links work on Instagram and Facebook.", field: "accountId" };
    }
    const handle =
      parsed.value.platform === "instagram"
        ? account.username
        : pageHandle(String(formData.get("pageHandle") ?? "") || account.username);
    if (!handle) {
      return {
        error: "Type your Page's username, as in facebook.com/yourpage.",
        field: "pageHandle",
      };
    }
    link = { code, url: chatLink(parsed.value.platform, handle, code) };
  }
  const turnOn = formData.get("intent") !== "draft";
  const held = turnOn && (await automationsPaused(db, tenant.id).catch(() => false));
  try {
    const social = getSocialProvider();
    const { id } = await social.createWorkflow({
      profileId: tenant.zernioProfileId,
      accountId: parsed.value.accountId,
      platform: parsed.value.platform,
      name: parsed.value.name,
      ...(link ? { description: link.url } : {}),
      graph: buildFlow({ ...parsed.value, ...(link ? { referral: link.code } : {}) }),
      signal: AbortSignal.timeout(15_000),
    });
    if (held) {
      await holdWhilePaused(db, {
        tenantId: tenant.id,
        item: { kind: "flow", id },
        actor: tenant.userId,
      });
    } else if (turnOn) {
      await social.setWorkflowActive({ id, active: true, signal: AbortSignal.timeout(15_000) });
    }
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "saveFlow" } });
    return { error: UNAVAILABLE };
  }
  await writeAudit(db, {
    tenantId: tenant.id,
    action: "automation_created",
    actor: tenant.userId,
    details: {
      kind: link ? "chat_link" : "chat_flow",
      active: turnOn,
      steps: parsed.value.steps.length,
    },
  });
  revalidatePath("/teach/automations", "layout");
  return { savedAt: Date.now() };
}

/** Turn a chat flow on, pause it, or delete it (`op`: on | off | delete). */
export async function changeFlow(
  _prev: AutomationFormState,
  formData: FormData,
): Promise<AutomationFormState> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const id = String(formData.get("id") ?? "");
  const op = String(formData.get("op") ?? "");
  if (!id || !["on", "off", "delete"].includes(op) || !tenant.zernioProfileId) {
    return { error: "Something went wrong. Reload the page." };
  }
  const social = getSocialProvider();
  let held = false;
  try {
    const flows = await social.listWorkflows({
      profileId: tenant.zernioProfileId,
      signal: AbortSignal.timeout(10_000),
    });
    if (!flows.some((f) => f.id === id)) return { error: "Something went wrong. Reload the page." };
    held = op === "on" && (await automationsPaused(getServiceClient(), tenant.id));
    if (op === "delete") await social.deleteWorkflow({ id, signal: AbortSignal.timeout(15_000) });
    else if (!held)
      await social.setWorkflowActive({
        id,
        active: op === "on",
        signal: AbortSignal.timeout(15_000),
      });
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "changeFlow" } });
    return { error: UNAVAILABLE };
  }
  await clearHolds(getServiceClient(), tenant.id, { kind: "flow", id });
  if (held) {
    await holdWhilePaused(getServiceClient(), {
      tenantId: tenant.id,
      item: { kind: "flow", id },
      actor: tenant.userId,
    });
  }
  await writeAudit(getServiceClient(), {
    tenantId: tenant.id,
    action:
      op === "delete"
        ? "automation_deleted"
        : op === "on"
          ? "automation_turned_on"
          : "automation_turned_off",
    actor: tenant.userId,
    details: { kind: "chat_flow", automationId: id },
  });
  revalidatePath("/teach/automations", "layout");
  return { savedAt: Date.now() };
}

/** Create a sequence (T77c): saved as a draft, then turned on unless "Save as draft". */
export async function saveSequence(
  _prev: AutomationFormState,
  formData: FormData,
): Promise<AutomationFormState> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  if (!tenant.zernioProfileId) return { error: "Connect an account first." };
  const parsed = parseSequenceForm(formData);
  if (!parsed.ok) return { error: parsed.error, field: parsed.field };
  const db = getServiceClient();
  const { data: account } = await db
    .from("social_accounts")
    .select("id")
    .eq("tenant_id", tenant.id)
    .eq("zernio_account_id", parsed.value.accountId)
    .eq("platform", parsed.value.platform)
    .eq("status", "active")
    .maybeSingle();
  if (!account)
    return { error: "Pick one of this brand's connected accounts.", field: "accountId" };
  const turnOn = formData.get("intent") !== "draft";
  const held = turnOn && (await automationsPaused(db, tenant.id).catch(() => false));
  try {
    const social = getSocialProvider();
    const { id } = await social.createSequence({
      profileId: tenant.zernioProfileId,
      accountId: parsed.value.accountId,
      platform: parsed.value.platform,
      name: parsed.value.name,
      steps: toSequenceSteps(parsed.value.steps),
      exitOnReply: parsed.value.exitOnReply,
      exitOnUnsubscribe: parsed.value.exitOnUnsubscribe,
      signal: AbortSignal.timeout(15_000),
    });
    if (held) {
      await holdWhilePaused(db, {
        tenantId: tenant.id,
        item: { kind: "sequence", id },
        actor: tenant.userId,
      });
    } else if (turnOn) {
      await social.setSequenceActive({ id, active: true, signal: AbortSignal.timeout(15_000) });
    }
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "saveSequence" } });
    return { error: UNAVAILABLE };
  }
  await writeAudit(db, {
    tenantId: tenant.id,
    action: "automation_created",
    actor: tenant.userId,
    details: { kind: "sequence", active: turnOn, steps: parsed.value.steps.length },
  });
  revalidatePath("/teach/automations", "layout");
  return { savedAt: Date.now() };
}

export type EnrollState = AutomationFormState & { enrolled?: number; failed?: number };

/**
 * Turn a sequence on, pause it, delete it, or add everyone with a tag (`op`: on | off | delete
 * | enroll). Adding people messages them on the brand's behalf, so it's owner/admin only too.
 */
export async function changeSequence(_prev: EnrollState, formData: FormData): Promise<EnrollState> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const id = String(formData.get("id") ?? "");
  const op = String(formData.get("op") ?? "");
  if (!id || !["on", "off", "delete", "enroll"].includes(op) || !tenant.zernioProfileId) {
    return { error: "Something went wrong. Reload the page." };
  }
  const social = getSocialProvider();
  let result: { enrolled: number; failed: number } | null = null;
  let held = false;
  try {
    const list = await social.listSequences({
      profileId: tenant.zernioProfileId,
      signal: AbortSignal.timeout(10_000),
    });
    const seq = list.find((s) => s.id === id);
    if (!seq) return { error: "Something went wrong. Reload the page." };
    if (op === "delete") await social.deleteSequence({ id, signal: AbortSignal.timeout(15_000) });
    else if (op === "on" || op === "off") {
      held = op === "on" && (await automationsPaused(getServiceClient(), tenant.id));
      if (!held)
        await social.setSequenceActive({
          id,
          active: op === "on",
          signal: AbortSignal.timeout(15_000),
        });
    } else {
      const tag = String(formData.get("tag") ?? "").trim();
      if (!tag) return { error: "Type the tag of the people to add.", field: "tag" };
      const contactIds = await social.listContactIdsByTag({
        profileId: tenant.zernioProfileId,
        accountId: seq.accountId,
        tag,
        signal: AbortSignal.timeout(15_000),
      });
      if (!contactIds.length) {
        return { error: `No one tagged “${tag}” can get messages there.`, field: "tag" };
      }
      result = await social.enrollInSequence({
        id,
        contactIds,
        signal: AbortSignal.timeout(20_000),
      });
    }
  } catch (error) {
    Sentry.captureException(error, {
      extra: { tenantId: tenant.id, step: `changeSequence:${op}` },
    });
    return { error: UNAVAILABLE };
  }
  if (op !== "enroll") await clearHolds(getServiceClient(), tenant.id, { kind: "sequence", id });
  if (held) {
    await holdWhilePaused(getServiceClient(), {
      tenantId: tenant.id,
      item: { kind: "sequence", id },
      actor: tenant.userId,
    });
  }
  await writeAudit(getServiceClient(), {
    tenantId: tenant.id,
    action:
      op === "delete"
        ? "automation_deleted"
        : op === "enroll"
          ? "sequence_enrolled"
          : op === "on"
            ? "automation_turned_on"
            : "automation_turned_off",
    actor: tenant.userId,
    details: { kind: "sequence", automationId: id, ...(result ?? {}) },
  });
  revalidatePath("/teach/automations", "layout");
  return { savedAt: Date.now(), ...(result ?? {}) };
}

/**
 * Follow up quiet leads (design "Billing round 2" §4, approved 18 Nov): the owner's follow-up,
 * once; saving remakes its Zernio sequences. It messages people on the brand's behalf, so owner
 * and admin only, and only on a plan that includes it.
 */
export async function saveFollowupsAction(
  _prev: AutomationFormState,
  formData: FormData,
): Promise<AutomationFormState> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  if (!tenant.zernioProfileId) return { error: "Connect an account first." };
  const parsed = parseFollowupForm((f) => formData.get(f));
  if (!parsed.ok) return { error: parsed.error, field: parsed.field };
  const db = getServiceClient();
  if (parsed.value.enabled && !(await planAllowsFollowUps(db, tenant.id))) {
    return { error: `${upgradeLine("follow_ups")} See Your plan.` };
  }
  try {
    await saveFollowups(
      { db, social: getSocialProvider() },
      {
        tenantId: tenant.id,
        profileId: tenant.zernioProfileId,
        actor: tenant.userId,
        settings: parsed.value,
      },
    );
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "saveFollowups" } });
    return { error: UNAVAILABLE };
  }
  revalidatePath("/teach/automations", "layout");
  return { savedAt: Date.now() };
}
