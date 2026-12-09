import "server-only";
import * as Sentry from "@sentry/nextjs";
import { writeAudit } from "@/lib/audit";
import type { LlmClient } from "@/lib/llm";
import { loadTenantAiSpend } from "@/lib/llm/spend";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  checkNextPosts,
  NEXT_POSTS_PER_HOUR,
  NEXT_POSTS_PROMPT_VERSION,
  nextPostsOutputSchema,
  nextPostsSystemPrompt,
  nextPostsUserPrompt,
  type NextPostIdea,
  type NextPostsInput,
} from "./next-posts-prompt";

// Step 5 "Your next 3 posts are ready": Worker Bee writes the 3 posts in one call through
// src/lib/llm (purpose caption, recorded in ai_usage), never past the monthly AI cap. The audit
// row keeps ids and counts only, never the text (rule 10).

export type NextPostsRunResult =
  | { ok: true; posts: NextPostIdea[] }
  | {
      ok: false;
      reason: "ai_cap_reached" | "hourly_limit" | "not_set_up" | "invented" | "failed";
    };

export async function writeNextPosts(
  deps: { db: ServiceClient; llm: LlmClient | null },
  input: NextPostsInput & { tenantId: string; actor: string; now?: Date },
): Promise<NextPostsRunResult> {
  const { db, llm } = deps;
  if (!llm) return { ok: false, reason: "not_set_up" };
  const now = input.now ?? new Date();
  const since = new Date(now.getTime() - 3_600_000).toISOString();
  const [{ count }, spend] = await Promise.all([
    db
      .from("audit_log")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", input.tenantId)
      .eq("action", "next_posts_written")
      .gte("created_at", since),
    loadTenantAiSpend(db, input.tenantId, now),
  ]);
  if (spend.level === "reached") return { ok: false, reason: "ai_cap_reached" };
  if ((count ?? 0) >= NEXT_POSTS_PER_HOUR) return { ok: false, reason: "hourly_limit" };

  const audit = (details: Record<string, unknown>) =>
    writeAudit(db, {
      tenantId: input.tenantId,
      action: "next_posts_written",
      actor: input.actor,
      details: {
        version: NEXT_POSTS_PROMPT_VERSION,
        tag: input.tag,
        reach: input.reach,
        facts: input.facts.length,
        ...details,
      },
    });

  try {
    const { object, model } = await llm.generateObject({
      tenantId: input.tenantId,
      purpose: "caption",
      schema: nextPostsOutputSchema,
      system: nextPostsSystemPrompt(input),
      prompt: nextPostsUserPrompt(input),
      signal: AbortSignal.timeout(45_000),
    });
    const checked = checkNextPosts(object, input);
    await audit({ model, ...(checked.ok ? {} : { refused: checked.reason }) });
    if (!checked.ok) {
      return { ok: false, reason: checked.reason === "invented" ? "invented" : "failed" };
    }
    return { ok: true, posts: checked.posts };
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: input.tenantId, step: "next_posts" } });
    await audit({ failed: true }).catch(() => undefined);
    return { ok: false, reason: "failed" };
  }
}
