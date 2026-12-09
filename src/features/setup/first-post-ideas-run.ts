import "server-only";
import * as Sentry from "@sentry/nextjs";
import { writeAudit } from "@/lib/audit";
import type { LlmClient } from "@/lib/llm";
import { loadTenantAiSpend } from "@/lib/llm/spend";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  checkIdeaDrafts,
  IDEAS_PROMPT_VERSION,
  ideasOutputSchema,
  ideasSystemPrompt,
  ideasUserPrompt,
  type IdeaDraft,
  type IdeaDraftsInput,
} from "./first-post-ideas";
import { FIRST_POST_AI_ACTIONS, FIRST_POSTS_PER_HOUR } from "./first-post-prompt";

// Step 2's "Need an idea?": Worker Bee's 3 drafts in one call through src/lib/llm (purpose caption,
// recorded in ai_usage), never past the monthly AI cap, and under the same hourly limit as the
// first post's writing (the two share it). The audit row keeps counts only, never the captions or
// the drafts (rule 10).

export type IdeasRunResult =
  | { ok: true; drafts: IdeaDraft[] }
  | {
      ok: false;
      reason: "ai_cap_reached" | "hourly_limit" | "not_set_up" | "invented" | "failed";
    };

export async function writeIdeaDrafts(
  deps: { db: ServiceClient; llm: LlmClient | null },
  input: IdeaDraftsInput & { tenantId: string; actor: string; more: boolean; now?: Date },
): Promise<IdeasRunResult> {
  const { db, llm } = deps;
  if (!llm) return { ok: false, reason: "not_set_up" };
  const now = input.now ?? new Date();
  const since = new Date(now.getTime() - 3_600_000).toISOString();
  const [{ count }, spend] = await Promise.all([
    db
      .from("audit_log")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", input.tenantId)
      .in("action", FIRST_POST_AI_ACTIONS)
      .gte("created_at", since),
    loadTenantAiSpend(db, input.tenantId, now),
  ]);
  if (spend.level === "reached") return { ok: false, reason: "ai_cap_reached" };
  if ((count ?? 0) >= FIRST_POSTS_PER_HOUR) return { ok: false, reason: "hourly_limit" };

  const audit = (details: Record<string, unknown>) =>
    writeAudit(db, {
      tenantId: input.tenantId,
      action: "first_post_ideas_written",
      actor: input.actor,
      details: {
        version: IDEAS_PROMPT_VERSION,
        more: input.more,
        tag: input.tag,
        reach: input.reach,
        facts: input.facts.length,
        captions: input.captions.length,
        ...details,
      },
    });

  try {
    const { object, model } = await llm.generateObject({
      tenantId: input.tenantId,
      purpose: "caption",
      schema: ideasOutputSchema,
      system: ideasSystemPrompt(input),
      prompt: ideasUserPrompt(input),
      signal: AbortSignal.timeout(45_000),
    });
    const checked = checkIdeaDrafts(object, input);
    await audit(
      checked.ok
        ? { model, drafts: checked.drafts.length, dropped: checked.dropped }
        : { model, refused: checked.reason },
    );
    if (!checked.ok) {
      return { ok: false, reason: checked.reason === "invented" ? "invented" : "failed" };
    }
    return { ok: true, drafts: checked.drafts };
  } catch (error) {
    Sentry.captureException(error, {
      extra: { tenantId: input.tenantId, step: "first_post_ideas" },
    });
    await audit({ failed: true }).catch(() => undefined);
    return { ok: false, reason: "failed" };
  }
}
