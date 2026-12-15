import { cleanLeakedReply, GARBLED_DRAFT_REASON } from "@/lib/draft-leak";
import { inboxRules, platformLabel } from "@/lib/social/platforms";
import { retrieveKbEntries, type KbMatch } from "@/features/knowledge-base";
import type { LlmClient } from "@/lib/llm/client";
import type { ServiceClient } from "@/lib/supabase/service";
import type { VoiceProfile } from "@/lib/voice/profile";
import { groundingIssues, type GroundingIssue } from "./grounding";
import {
  DRAFT_PROMPT_VERSION,
  DRAFT_PROMPTS,
  draftOutputSchema,
  toDraftResult,
  type CalendarContext,
  type DraftPromptVersion,
  type DraftResult,
  type ThreadMessage,
} from "./prompts";

/**
 * What the business info is searched with (T30): the latest message, plus the customer's previous
 * message when there is one, so "how about Sunday?" still finds Opening hours.
 */
export function retrievalQuery(text: string, history: ThreadMessage[] = []): string {
  const previous = history.filter((m) => m.from === "customer").slice(-1);
  return [...previous.map((m) => m.text), text].join("\n").trim();
}

/** The first prompt version that shows a comment's post caption (versions are dates). */
const POST_PROMPT_SINCE: DraftPromptVersion = "2026-12-09.1";

export interface GeneratedDraft {
  result: DraftResult;
  facts: KbMatch[];
  model: string;
  issues: GroundingIssue[];
  needsHuman: boolean;
  needsHumanReason: string | null;
}

/**
 * Hotfix 26 Nov: a model can put the other fields inside `reply` ("… needsHuman: false reason:
 * null lead: null}{"). The reply is cleaned and, when anything was removed, goes to the owner:
 * auto mode never sends a cleaned draft.
 */
export function garbledToOwner(result: DraftResult): DraftResult {
  const { reply, cleaned } = cleanLeakedReply(result.reply);
  if (!cleaned) return result;
  return {
    ...result,
    reply,
    needsHuman: true,
    reason: [GARBLED_DRAFT_REASON, result.reason].filter(Boolean).join("; "),
  };
}

/**
 * Pure: whether a draft goes to the owner as "needs you" (needs_human) instead of waiting for
 * their OK. 2 Dec: an unclear message's question or a complaint's apology needs no business info,
 * and the owner approves every one of them, so the model's "not covered" doesn't hand it over. A
 * garbled reply still does, and so do an amount or contact not in the facts and a reply too long.
 */
export function handOver(input: {
  category: string;
  result: DraftResult;
  garbled: boolean;
  issues: GroundingIssue[];
  tooLong: string | null;
}): { needsHuman: boolean; needsHumanReason: string | null } {
  const { result, issues, tooLong } = input;
  const ownerCall = input.category === "unclear" || input.category === "complaint";
  const modelSays = ownerCall ? input.garbled : result.needsHuman;
  const needsHuman = modelSays || issues.length > 0 || !!tooLong;
  const needsHumanReason = needsHuman
    ? [ownerCall && !modelSays ? null : result.reason, ...issues, tooLong]
        .filter(Boolean)
        .join("; ")
        .slice(0, 300) || "not covered"
    : null;
  return { needsHuman, needsHumanReason };
}

/**
 * Retrieval + LLM draft + grounding check, without storing anything. Shared by the job step and
 * scripts/draft-preview so the preview shows exactly what production would draft.
 */
export async function generateDraft(
  deps: { db: ServiceClient; llm: LlmClient },
  input: {
    tenantId: string;
    itemId?: string | null;
    businessName: string;
    kind: "comment" | "dm" | "review";
    category: string;
    text: string;
    signal?: () => AbortSignal;
    /** Another prompt version (the Lab); production uses the current one. */
    promptVersion?: DraftPromptVersion;
    /** Earlier messages of the DM thread, oldest first (T30). */
    history?: ThreadMessage[];
    /** The account's platform (T61): named in the prompt, and its reply length is enforced. */
    platform?: string;
    /** Booking requests with a connected calendar (T81d): the owner's busy times. */
    calendar?: CalendarContext | null;
    /** The owner's confirmed voice (style only); never a source of facts. */
    voice?: VoiceProfile | null;
    /**
     * A comment's post caption (Automations round 2, 9 Dec): the reply is about that post, and
     * an amount in the owner's caption counts as grounded (rule 8).
     */
    postCaption?: string | null;
    /**
     * Try it first (15 Dec): the facts to answer from, given directly (the sample café, Google's
     * held facts). The business's own search is skipped; the same rules and checks apply.
     */
    facts?: KbMatch[];
  },
): Promise<GeneratedDraft> {
  const prompts = DRAFT_PROMPTS[input.promptVersion ?? DRAFT_PROMPT_VERSION];
  const facts =
    input.facts ??
    (await retrieveKbEntries(deps, {
      tenantId: input.tenantId,
      itemId: input.itemId,
      query: retrievalQuery(input.text, input.history),
      signal: input.signal?.(),
    }));
  const { object, model } = await deps.llm.generateObject({
    purpose: "draft",
    tenantId: input.tenantId,
    itemId: input.itemId,
    schema: draftOutputSchema,
    system: prompts.system(input.businessName),
    prompt: prompts.user({
      kind: input.kind,
      category: input.category,
      text: input.text,
      facts,
      history: input.history,
      platform: input.platform,
      calendar: input.calendar ?? null,
      voice: input.voice ?? null,
      postCaption: input.postCaption ?? null,
    }),
    signal: input.signal?.(),
  });
  const raw = toDraftResult(object);
  const result = garbledToOwner(raw);

  // Rule 8: an amount or contact the facts (or the owner's own post) don't contain goes to the
  // owner, not out. Older prompt versions never saw the caption, so it counts only for this one.
  const sawPost = (input.promptVersion ?? DRAFT_PROMPT_VERSION) >= POST_PROMPT_SINCE;
  const issues = groundingIssues(result.reply, facts, sawPost ? input.postCaption : null);
  // Longer than the platform takes: the owner shortens it (it would be refused when sent).
  const max = input.platform ? inboxRules(input.platform).replyMax : null;
  const tooLong =
    max && result.reply.length > max
      ? `too long for ${platformLabel(input.platform!)} (${max} characters max)`
      : null;
  const { needsHuman, needsHumanReason } = handOver({
    category: input.category,
    result,
    garbled: result !== raw,
    issues,
    tooLong,
  });
  return { result, facts, model, issues, needsHuman, needsHumanReason };
}
