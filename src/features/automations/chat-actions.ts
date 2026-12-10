"use server";

import * as Sentry from "@sentry/nextjs";
import { NoObjectGeneratedError } from "ai";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redraftAfterAnswerChange } from "@/features/catch-up";
import { embedEntry } from "@/features/knowledge-base";
import { looksSecret } from "@/lib/secrets";
import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import { markFactChecked } from "@/lib/facts";
import { getLlmClientOrNull } from "@/lib/llm";
import { asMessageData } from "@/lib/llm/prompt-data";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";
import {
  automationInputs,
  buildTurn,
  CHAT_TEXT_MAX,
  chatDraftSchema,
  chatOutputSchema,
  chatSystemPrompt,
  chatTurn,
  chatUserPrompt,
  draftFromAutomation,
  FACT_INFO,
  firesLocally,
  goalOutput,
  LINK_FACTS,
  linksIn,
  linkValue,
  mockChatOutput,
  SAVED_LINE,
  sameLink,
  wouldFire,
  type ChatDraft,
  type ChatTurn,
} from "./chat";
import {
  chatAllowed,
  CHAT_TYPED_ACTION,
  loadChatAccounts,
  loadDraftIds,
  loadLinkFacts,
  loadMenuPhoto,
  ownedCommentAutomations,
} from "./chat-store";
import { afterFactsChanged, factsBefore } from "./fact-sync-store";
import { automationsPaused, heldIds, holdWhilePaused } from "./holds-store";
import { dropsPublicReply, PUBLIC_REPLY_STAYS } from "./public-reply";
import { wordTakenBy, wordTakenLine } from "./word-clash";

// The automations chat (Teach redesign part 2). Owner and admin only (decision 18): every action
// checks the role first, then writes with the service role and audits (rule 11). Ids, counts and
// outcomes only in audit rows and logs: never what the owner typed (rule 10). No chat history is
// kept (decision 2): the conversation lives in the page.

const UNAVAILABLE = "That couldn't be saved right now. Try again in a moment.";
const RELOAD = "Something went wrong. Reload the page.";
const PATH = "/teach/automations";

const sendSchema = z.object({
  text: z.string().trim().min(1).max(CHAT_TEXT_MAX),
  current: chatDraftSchema.nullable(),
});

/**
 * The chat box: secrets stop here (no AI call); then, within the hourly limit and the monthly AI
 * cap (decision 3), the AI reads the words into one action (zod-checked), which code turns into
 * one of Waggle's turns. Counted toward the AI cap like setup's chat (purpose "setup", live).
 */
export async function sendToWaggle(input: {
  text: string;
  current: ChatDraft | null;
}): Promise<ChatTurn> {
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success) return { kind: "error" };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { kind: "error" };
  const db = getServiceClient();
  const { text, current } = parsed.data;
  const audit = (outcome: string) =>
    writeAudit(db, {
      tenantId: tenant.id,
      action: CHAT_TYPED_ACTION,
      actor: tenant.userId,
      details: { outcome, length: text.length, change: !!current },
    });
  if (looksSecret(text)) {
    await audit("secret");
    return { kind: "secret" };
  }
  const allowed = await chatAllowed(db, tenant.id);
  const llm = getLlmClientOrNull();
  if (allowed !== "ok" || !llm) {
    const kind = allowed === "capped" ? "capped" : "limited";
    await audit(kind);
    return { kind };
  }
  const [facts, accounts, menuPhoto] = await Promise.all([
    loadLinkFacts(db, tenant.id),
    loadChatAccounts(db, tenant.id),
    loadMenuPhoto(db, tenant.id),
  ]);
  let turn: ChatTurn;
  try {
    const result = await llm.generateObject({
      tenantId: tenant.id,
      purpose: "setup",
      schema: chatOutputSchema,
      system: chatSystemPrompt(),
      prompt: chatUserPrompt({ text, facts, accounts, current, escape: asMessageData }),
      mock: () => mockChatOutput(text, !!current),
    });
    turn = chatTurn(result.object, { text, facts, accounts, current, menuPhoto });
  } catch (err) {
    // Ids only: the model's text (which can echo the owner's) never reaches Sentry (rule 10).
    const unreadable = NoObjectGeneratedError.isInstance(err);
    Sentry.captureException(unreadable ? new Error("automation_chat: unreadable output") : err, {
      extra: { tenantId: tenant.id, step: "automation_chat" },
    });
    turn = unreadable
      ? { kind: "clarify", line: "I didn't follow that. Try saying it another way.", say: null }
      : { kind: "error" };
  }
  await audit(turn.kind);
  return turn;
}

const goalSchema = z.object({
  sends: z.enum(LINK_FACTS).nullable(),
  words: z.array(z.string().trim().min(1).max(40)).max(5).optional(),
});

/**
 * A goal card or an Inbox suggestion (no AI, so it works at the AI cap, decision 3): a
 * comment-to-DM draft for the business type's link, from Business info.
 */
export async function startGoalDraft(input: {
  sends: string | null;
  words?: string[];
}): Promise<ChatTurn> {
  const parsed = goalSchema.safeParse(input);
  if (!parsed.success) return { kind: "error" };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { kind: "error" };
  const db = getServiceClient();
  const [facts, accounts, menuPhoto] = await Promise.all([
    loadLinkFacts(db, tenant.id),
    loadChatAccounts(db, tenant.id),
    loadMenuPhoto(db, tenant.id),
  ]);
  return buildTurn(goalOutput({ sends: parsed.data.sends, words: parsed.data.words }), {
    text: "",
    facts,
    accounts,
    current: null,
    menuPhoto,
  });
}

/** "Change in chat" (decision 2): a saved automation as the chat's draft (nothing is kept). */
export async function startChangeInChat(input: {
  id: string;
}): Promise<{ draft?: ChatDraft; error?: string }> {
  const id = z.string().min(1).max(100).safeParse(input.id);
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  if (!id.success || !tenant.zernioProfileId) return { error: RELOAD };
  try {
    const owned = await ownedCommentAutomations(tenant.zernioProfileId);
    const a = owned.get(id.data);
    if (!a) return { error: RELOAD };
    return { draft: draftFromAutomation(a, await loadLinkFacts(getServiceClient(), tenant.id)) };
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "startChangeInChat" } });
    return { error: UNAVAILABLE };
  }
}

const idsSchema = z.record(z.string().min(1).max(100), z.string().min(1).max(100));

/** Rule 8: a draft's link must be one of the owner's Business info links. */
async function linkKnown(tenantId: string, link: string | null): Promise<boolean> {
  if (!link) return true;
  const facts = await loadLinkFacts(getServiceClient(), tenantId);
  return Object.values(facts).some((f) => sameLink(f!.value, link));
}

/**
 * The draft card is ready, or changed: the draft is saved in Zernio switched off (a paused
 * automation per ticked account), so Try a comment can dry-run it and Turn on only switches it
 * on. Accounts unticked since are deleted (drafts only). Returns each account's automation id.
 */
export async function saveChatDraft(input: {
  draft: ChatDraft;
  ids: Record<string, string>;
}): Promise<{ ids?: Record<string, string>; error?: string }> {
  const draft = chatDraftSchema.safeParse(input.draft);
  const ids = idsSchema.safeParse(input.ids);
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  if (!draft.success || !ids.success) return { error: RELOAD };
  if (!tenant.zernioProfileId) return { error: "Connect an account first." };
  const db = getServiceClient();
  if (!(await linkKnown(tenant.id, draft.data.link))) return { error: RELOAD };
  const [accounts, menuPhoto] = await Promise.all([
    loadChatAccounts(db, tenant.id),
    loadMenuPhoto(db, tenant.id),
  ]);
  const inputs = automationInputs(draft.data, accounts, menuPhoto);
  if (!inputs.length) return { error: "Pick one of this brand's connected accounts." };
  const social = getSocialProvider();
  const next: Record<string, string> = {};
  try {
    const [owned, drafts] = await Promise.all([
      ownedCommentAutomations(tenant.zernioProfileId),
      loadDraftIds(db, tenant.id),
    ]);
    for (const { accountId, input: automation } of inputs) {
      let id: string | undefined = ids.data[accountId];
      // A public reply taken off a draft: Zernio can't clear it, so the draft (off, never turned
      // on) is made again without it below, and the old one deleted once the new one exists.
      let replaces: string | null = null;
      if (id && owned.has(id) && dropsPublicReply(owned.get(id), automation)) {
        if (!drafts.has(id) || owned.get(id)!.isActive) return { error: PUBLIC_REPLY_STAYS };
        replaces = id;
        id = undefined;
      }
      if (id && owned.has(id)) {
        await social.updateCommentAutomation({
          id,
          // Part 3: a photo it no longer sends is taken off.
          automation:
            owned.get(id)!.dmMedia && !automation.dmMedia
              ? { ...automation, dmMedia: null }
              : automation,
          signal: AbortSignal.timeout(15_000),
        });
        next[accountId] = id;
        await writeAudit(db, {
          tenantId: tenant.id,
          action: "automation_updated",
          actor: tenant.userId,
          details: { kind: "comment_dm", automationId: id, via: "chat", active: false },
        });
      } else {
        const created = await social.createCommentAutomation({
          profileId: tenant.zernioProfileId,
          automation,
          isActive: false,
          signal: AbortSignal.timeout(15_000),
        });
        next[accountId] = created.id;
        await writeAudit(db, {
          tenantId: tenant.id,
          action: "automation_drafted",
          actor: tenant.userId,
          details: { kind: "comment_dm", automationId: created.id, via: "chat" },
        });
        if (replaces) {
          await social.deleteCommentAutomation({
            id: replaces,
            signal: AbortSignal.timeout(15_000),
          });
          await writeAudit(db, {
            tenantId: tenant.id,
            action: "automation_deleted",
            actor: tenant.userId,
            details: {
              kind: "comment_dm",
              automationId: replaces,
              via: "chat",
              replacedBy: created.id,
            },
          });
        }
      }
    }
    // Unticked accounts: their drafts go (never a saved, switched-on automation).
    for (const [accountId, id] of Object.entries(ids.data)) {
      if (next[accountId] || !owned.has(id) || !drafts.has(id) || owned.get(id)!.isActive) continue;
      await social.deleteCommentAutomation({ id, signal: AbortSignal.timeout(15_000) });
      await writeAudit(db, {
        tenantId: tenant.id,
        action: "automation_deleted",
        actor: tenant.userId,
        details: { kind: "comment_dm", automationId: id, via: "chat" },
      });
    }
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "saveChatDraft" } });
    return { error: UNAVAILABLE };
  }
  revalidatePath(PATH, "layout");
  return { ids: next };
}

/** Turn on: the draft's automations are switched on (Walter's "… is live"). */
export async function turnOnChatDraft(input: { ids: string[] }): Promise<{ error?: string }> {
  const ids = z.array(z.string().min(1).max(100)).min(1).max(6).safeParse(input.ids);
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  if (!ids.success || !tenant.zernioProfileId) return { error: RELOAD };
  const db = getServiceClient();
  const social = getSocialProvider();
  try {
    const owned = await ownedCommentAutomations(tenant.zernioProfileId);
    if (ids.data.some((id) => !owned.has(id))) return { error: RELOAD };
    // Decision 7: two all-posts automations can't share a word.
    const held = await heldIds(db, tenant.id);
    for (const id of ids.data) {
      const a = owned.get(id)!;
      const taken = wordTakenBy(
        {
          words: a.keywords,
          accountId: a.accountId,
          trigger: a.trigger,
          platformPostId: a.platformPostId,
          selfIds: ids.data,
        },
        [...owned.values()],
        held,
      );
      if (taken) return { error: wordTakenLine(taken) };
    }
    // Automations paused (staging QA, 10 Dec): it stays off, held, and comes on with the rest.
    const paused = await automationsPaused(db, tenant.id);
    for (const id of ids.data) {
      if (paused) {
        await holdWhilePaused(db, {
          tenantId: tenant.id,
          item: { kind: "comment", id },
          actor: tenant.userId,
        });
      } else {
        await social.updateCommentAutomation({
          id,
          isActive: true,
          signal: AbortSignal.timeout(15_000),
        });
      }
      await writeAudit(db, {
        tenantId: tenant.id,
        action: "automation_turned_on",
        actor: tenant.userId,
        details: {
          kind: "comment_dm",
          automationId: id,
          via: "chat",
          ...(paused ? { held: true } : {}),
        },
      });
    }
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "turnOnChatDraft" } });
    return { error: UNAVAILABLE };
  }
  revalidatePath(PATH, "layout");
  return {};
}

/**
 * Change in chat's "Save changes": the saved automation takes the draft's words, message, link
 * and public reply; switched on or off stays as it was.
 */
export async function saveChatChanges(input: {
  draft: ChatDraft;
  id: string;
}): Promise<{ error?: string }> {
  const draft = chatDraftSchema.safeParse(input.draft);
  const id = z.string().min(1).max(100).safeParse(input.id);
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  if (!draft.success || !id.success || !tenant.zernioProfileId) return { error: RELOAD };
  const db = getServiceClient();
  if (!(await linkKnown(tenant.id, draft.data.link))) return { error: RELOAD };
  try {
    const owned = await ownedCommentAutomations(tenant.zernioProfileId);
    const a = owned.get(id.data);
    if (!a) return { error: RELOAD };
    const [accounts, menuPhoto] = await Promise.all([
      loadChatAccounts(db, tenant.id),
      loadMenuPhoto(db, tenant.id),
    ]);
    const [one] = automationInputs(
      { ...draft.data, accountIds: [a.accountId] },
      accounts,
      menuPhoto,
    );
    if (!one) return { error: RELOAD };
    if (dropsPublicReply(a, one.input)) return { error: PUBLIC_REPLY_STAYS };
    if (a.isActive) {
      const taken = wordTakenBy(
        {
          words: one.input.keywords,
          accountId: a.accountId,
          trigger: a.trigger,
          platformPostId: a.platformPostId,
          selfIds: [a.id],
        },
        [...owned.values()],
        await heldIds(db, tenant.id),
      );
      if (taken) return { error: wordTakenLine(taken) };
    }
    await getSocialProvider().updateCommentAutomation({
      id: a.id,
      automation: a.dmMedia && !one.input.dmMedia ? { ...one.input, dmMedia: null } : one.input,
      signal: AbortSignal.timeout(15_000),
    });
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "automation_updated",
      actor: tenant.userId,
      details: { kind: "comment_dm", automationId: a.id, via: "chat", active: a.isActive },
    });
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "saveChatChanges" } });
    return { error: UNAVAILABLE };
  }
  revalidatePath(PATH, "layout");
  return {};
}

const trySchema = z.object({
  id: z.string().min(1).max(100).nullable(),
  text: z.string().trim().min(1).max(300),
  draft: chatDraftSchema,
});

/**
 * Try a comment (decision 16): whether a sample comment would start it, by Zernio's dry run of
 * the saved draft ("Nothing is claimed, sent or written"). A live automation with unsaved changes
 * is checked by our matcher instead (the dry run would read the saved words).
 */
export async function tryChatComment(input: {
  id: string | null;
  text: string;
  draft: ChatDraft;
}): Promise<{ fires?: boolean; error?: string }> {
  const parsed = trySchema.safeParse(input);
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  if (!parsed.success) return { error: "Type a comment to try." };
  let fires: boolean;
  try {
    if (parsed.data.id) {
      if (!tenant.zernioProfileId) return { error: RELOAD };
      const owned = await ownedCommentAutomations(tenant.zernioProfileId);
      if (!owned.has(parsed.data.id)) return { error: RELOAD };
      fires = wouldFire(
        await getSocialProvider().testCommentAutomation({
          id: parsed.data.id,
          text: parsed.data.text,
          signal: AbortSignal.timeout(10_000),
        }),
      );
    } else {
      fires = firesLocally(parsed.data.draft, parsed.data.text);
    }
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "tryChatComment" } });
    return { error: "That couldn't be checked right now. Try again in a moment." };
  }
  await writeAudit(getServiceClient(), {
    tenantId: tenant.id,
    action: "automation_tried",
    actor: tenant.userId,
    details: { automationId: parsed.data.id, fires, length: parsed.data.text.length },
  });
  return { fires };
}

const linkSchema = z.object({
  fact: z.enum(LINK_FACTS),
  value: z.string().max(300),
  entryId: z.uuid().nullable(),
});

/**
 * The owner's link, saved to Business info ("Saved to Business info too"): a new entry, or (the
 * owner picked their new one over Business info's, decision 4) the entry's link replaced.
 * Checked (the owner wrote it), audited, embedded; unsent drafts that used it are written again.
 */
export async function saveChatLink(input: {
  fact: string;
  value: string;
  entryId: string | null;
}): Promise<{ value?: string; entryId?: string; line?: string; error?: string }> {
  const parsed = linkSchema.safeParse(input);
  if (!parsed.success) return { error: RELOAD };
  const value = linkValue(parsed.data.value);
  if (!value) return { error: "That doesn't look like a link. Try again, like yourshop.com/book." };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const db = getServiceClient();
  const { fact, entryId } = parsed.data;
  // Part 3 (decision 13): automations sending the old link take the new one.
  const before = await factsBefore(db, tenant.id);
  let id: string;
  if (entryId) {
    const { data: entry } = await db
      .from("kb_entries")
      .select("id, content")
      .eq("id", entryId)
      .eq("tenant_id", tenant.id)
      .maybeSingle();
    if (!entry) return { error: RELOAD };
    const old = linksIn(entry.content)[0];
    const content = old ? entry.content.replace(old, value) : value;
    const { error } = await db
      .from("kb_entries")
      .update({ content })
      .eq("id", entryId)
      .eq("tenant_id", tenant.id);
    if (error) return { error: "Couldn't save. Try again." };
    id = entryId;
  } else {
    const { data, error } = await db
      .from("kb_entries")
      .insert({ tenant_id: tenant.id, title: FACT_INFO[fact].title, content: value })
      .select("id")
      .single();
    if (error || !data) return { error: "Couldn't save. Try again." };
    id = data.id;
  }
  await markFactChecked(db, {
    tenantId: tenant.id,
    kbEntryId: id,
    userId: tenant.userId,
    via: "edited",
  });
  await writeAudit(db, {
    tenantId: tenant.id,
    action: entryId ? "kb_entry_updated" : "kb_entry_created",
    actor: tenant.userId,
    details: { kbEntryId: id, from: "automations_chat", field: fact },
  });
  const llm = getLlmClientOrNull();
  try {
    if (llm) await embedEntry({ db, llm }, id);
  } catch (err) {
    // The job sweep embeds it later.
    Sentry.captureException(err, { extra: { kbEntryId: id } });
  }
  await afterFactsChanged(db, tenant, before);
  if (entryId) {
    try {
      await redraftAfterAnswerChange(db, {
        tenantId: tenant.id,
        kbEntryId: entryId,
        actor: tenant.userId,
      });
    } catch (err) {
      Sentry.captureException(err, { extra: { tenantId: tenant.id, kbEntryId: id } });
    }
  }
  return { value, entryId: id, line: SAVED_LINE };
}
