import "server-only";
import * as Sentry from "@sentry/nextjs";
import { writeAudit } from "@/lib/audit";
import type { LlmClient } from "@/lib/llm";
import { loadTenantAiSpend } from "@/lib/llm/spend";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  checkFirstPost,
  FIRST_POST_AI_ACTIONS,
  FIRST_POST_PROMPT_VERSION,
  FIRST_POSTS_PER_HOUR,
  firstPostOutputSchema,
  firstPostSystemPrompt,
  firstPostUserPrompt,
  type FirstPostInput,
} from "./first-post-prompt";

// Step 3 "Here's your post": Worker Bee writes it through src/lib/llm (purpose caption, recorded
// in ai_usage) and never past the monthly AI cap. The audit row keeps ids and counts only, never
// the text (rule 10).

export type FirstPostRunResult =
  | { ok: true; text: string }
  | {
      ok: false;
      reason: "ai_cap_reached" | "hourly_limit" | "not_set_up" | "invented" | "failed";
    };

export async function writeFirstPost(
  deps: { db: ServiceClient; llm: LlmClient | null },
  input: FirstPostInput & { tenantId: string; actor: string; now?: Date },
): Promise<FirstPostRunResult> {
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
      action: "first_post_written",
      actor: input.actor,
      details: {
        version: FIRST_POST_PROMPT_VERSION,
        mode: input.mode,
        tag: input.tag,
        photo: input.hasPhoto,
        facts: input.facts.length,
        ...details,
      },
    });

  try {
    const { object, model } = await llm.generateObject({
      tenantId: input.tenantId,
      purpose: "caption",
      schema: firstPostOutputSchema,
      system: firstPostSystemPrompt(input),
      prompt: firstPostUserPrompt(input),
      signal: AbortSignal.timeout(30_000),
    });
    const checked = checkFirstPost(object, input);
    await audit({ model, ...(checked.ok ? {} : { refused: checked.reason }) });
    if (!checked.ok) {
      return { ok: false, reason: checked.reason === "invented" ? "invented" : "failed" };
    }
    return { ok: true, text: checked.text };
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: input.tenantId, step: "first_post" } });
    await audit({ failed: true }).catch(() => undefined);
    return { ok: false, reason: "failed" };
  }
}
