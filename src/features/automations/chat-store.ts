import "server-only";
import * as Sentry from "@sentry/nextjs";
import { loadTenantAiSpend } from "@/lib/llm";
import { pictureUrl } from "@/lib/pictures";
import { getSocialProvider } from "@/lib/social";
import type { CommentAutomation } from "@/lib/social/types";
import type { ServiceClient } from "@/lib/supabase/service";
import { linkFactsFrom, wouldFire, type ChatAccount, type LinkFacts } from "./chat";
import { canDm, supportsCommentAutomation } from "./comment-dm";

// The chat's server side (Teach redesign part 2): what it reads (Business info links, the
// connected accounts), its typing limit, and which automations are chat drafts. Not in
// chat-actions.ts: every export of a "use server" file is callable from the browser.

/** Typed messages a brand may send the automations chat in an hour (as setup's box). */
export const CHAT_PER_HOUR = 30;

/** The audit action of one typed message (the hourly limit counts them). */
export const CHAT_TYPED_ACTION = "automation_chat_typed";

/** Outcomes that never reached the AI: not counted. */
const NOT_AI = ["secret", "limited", "capped"] as const;

/** Decision 3: "capped" at the monthly AI cap; "limited" past the hourly limit; else ok. */
export async function chatAllowed(
  db: ServiceClient,
  tenantId: string,
): Promise<"ok" | "limited" | "capped"> {
  const since = new Date(Date.now() - 3_600_000).toISOString();
  // Never a raw error on the chat (staging QA, 10 Dec): unknown counts as the limit.
  const [{ count, error }, spend] = await Promise.all([
    db
      .from("audit_log")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("action", CHAT_TYPED_ACTION)
      .not("details->>outcome", "in", `(${NOT_AI.join(",")})`)
      .gte("created_at", since),
    loadTenantAiSpend(db, tenantId, new Date()).catch(() => null),
  ]);
  if (!spend) return "limited";
  if (spend.level === "reached") return "capped";
  if (error) return "limited";
  return (count ?? 0) < CHAT_PER_HOUR ? "ok" : "limited";
}

/** Whether the AI cap is reached now (the page shows the chat's limit line before any typing). */
export async function aiCapReached(db: ServiceClient, tenantId: string): Promise<boolean> {
  try {
    return (await loadTenantAiSpend(db, tenantId, new Date())).level === "reached";
  } catch {
    return false;
  }
}

/** The owner's checked Business info links (only what they checked is used, as suggestions). */
export async function loadLinkFacts(db: ServiceClient, tenantId: string): Promise<LinkFacts> {
  const { data } = await db
    .from("kb_entries")
    .select("id, title, content")
    .eq("tenant_id", tenantId)
    .eq("needs_check", false)
    .order("created_at", { ascending: true })
    .limit(500);
  return linkFactsFrom(data ?? []);
}

/** Part 3 (decision 6b): the menu photo's public URL in Business info, or null. */
export async function loadMenuPhoto(db: ServiceClient, tenantId: string): Promise<string | null> {
  const { data } = await db
    .from("tenants")
    .select("menu_photo_path")
    .eq("id", tenantId)
    .maybeSingle();
  return pictureUrl(data?.menu_photo_path);
}

/** The brand's connected accounts a comment automation can use. */
export async function loadChatAccounts(
  db: ServiceClient,
  tenantId: string,
): Promise<ChatAccount[]> {
  const { data } = await db
    .from("social_accounts")
    .select("platform, username, zernio_account_id")
    .eq("tenant_id", tenantId)
    .eq("status", "active")
    .order("created_at");
  return (data ?? [])
    .filter((a) => supportsCommentAutomation(a.platform))
    .map((a) => ({ zernioId: a.zernio_account_id, platform: a.platform, username: a.username }));
}

/**
 * The comment automations made by the chat and never turned on: drafts (Walter's Drafts). Read
 * from the audit rows ("automation_drafted", then "automation_turned_on"); Zernio only has
 * on/off.
 */
export async function loadDraftIds(db: ServiceClient, tenantId: string): Promise<Set<string>> {
  const { data } = await db
    .from("audit_log")
    .select("action, details")
    .eq("tenant_id", tenantId)
    .in("action", ["automation_drafted", "automation_turned_on"])
    // The newest 2000, read oldest first (staging QA, 10 Dec: the oldest 2000 missed new drafts).
    .order("created_at", { ascending: false })
    .limit(2000);
  const drafts = new Set<string>();
  for (const row of [...(data ?? [])].reverse()) {
    const d = row.details as { automationId?: unknown } | null;
    const id = typeof d?.automationId === "string" ? d.automationId : null;
    if (!id) continue;
    if (row.action === "automation_drafted") drafts.add(id);
    else drafts.delete(id);
  }
  return drafts;
}

/** The brand's comment automations by id (Zernio ids aren't scoped to a brand). */
export async function ownedCommentAutomations(
  profileId: string,
): Promise<Map<string, CommentAutomation>> {
  const list = await getSocialProvider().listCommentAutomations({
    profileId,
    signal: AbortSignal.timeout(10_000),
  });
  return new Map(list.map((a) => [a.id, a]));
}

/** At most this many automations are dry-run for one Testing try. */
const TRIGGERS_MAX = 10;

/** One automation a customer comment would start (Testing, decision 16b). */
export interface TriggeredAutomation {
  name: string;
  /** The DM it sends (as the owner writes it), or null (a public reply only). */
  dm: string | null;
  publicReply: string | null;
}

/**
 * Testing (decision 16b): the switched-on comment automations a customer comment would start,
 * each by Zernio's own dry run (nothing is sent). One that can't be checked is left out.
 */
export async function automationsTriggeredBy(
  profileId: string | null,
  text: string,
  tenantId: string,
): Promise<TriggeredAutomation[]> {
  if (!profileId) return [];
  const social = getSocialProvider();
  try {
    const list = (
      await social.listCommentAutomations({ profileId, signal: AbortSignal.timeout(10_000) })
    )
      .filter((a) => a.isActive && a.trigger === "comment" && !a.platformPostId)
      .slice(0, TRIGGERS_MAX);
    const runs = await Promise.all(
      list.map(async (a) => {
        const decision = await social
          .testCommentAutomation({ id: a.id, text, signal: AbortSignal.timeout(8_000) })
          .catch(() => null);
        return decision && wouldFire(decision) ? a : null;
      }),
    );
    const seen = new Set<string>();
    const shown = (s: string | null) =>
      (s ?? "").replace(/\{\{\s*first_name\s*\}\}/g, "{first name}");
    return runs.flatMap((a) => {
      // The same automation on Instagram and Facebook shows once.
      if (!a || seen.has(a.name)) return [];
      seen.add(a.name);
      return [
        {
          name: a.name,
          dm: canDm(a.platform) && a.dmMessage ? shown(a.dmMessage) : null,
          publicReply: a.commentReply ? shown(a.commentReply) : null,
        },
      ];
    });
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId, step: "automationsTriggeredBy" } });
    return [];
  }
}
