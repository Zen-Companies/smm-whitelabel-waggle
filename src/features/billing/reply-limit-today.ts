import "server-only";
import { getServiceClient } from "@/lib/supabase/service";
import { replyLimitNote, replyLimitWarnWords } from "./reply-limit";
import { loadReplyLimit, planLimitsOn } from "./usage";

/**
 * Replies running low (Pricing Bible): Today's 80% note for an organization, in words. Out of
 * replies is said elsewhere, so it isn't here. Null while plan limits are off, there's no plan, or
 * there's nothing to say.
 */
export async function loadReplyLimitToday(orgId: string) {
  const db = getServiceClient();
  if (!(await planLimitsOn(db))) return null;
  const status = await loadReplyLimit(db, orgId, new Date());
  if (!status || status.limit.level !== "warn") return null;
  const note = replyLimitNote(status.limit, status.plan.plan);
  if (!note) return null;
  return {
    note,
    /** The note's words without any offer (no upgrade line on any plan): for the phone app. */
    words: replyLimitWarnWords(status.limit),
    limit: status.limit,
    free: status.plan.plan === "free",
  };
}
