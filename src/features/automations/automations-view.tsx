import * as Sentry from "@sentry/nextjs";
import QRCode from "qrcode";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { getSocialProvider } from "@/lib/social";
import type { ChatFlow, CommentAutomation, Sequence } from "@/lib/social/types";
import { createServerSupabase, getCurrentUser } from "@/lib/supabase/server";
import { planAllowsFollowUps } from "@/features/billing";
import { getServiceClient } from "@/lib/supabase/service";
import { AutomationsScreen } from "./automations-screen";
import { followupsLine, inboxSuggestions, toCards, type InboxSuggestion } from "./cards";
import { aiCapReached, loadDraftIds } from "./chat-store";
import { holdsByKey, loadHolds } from "./holds-store";
import type { Hold } from "./holds";
import { pictureUrl } from "@/lib/pictures";
import { OLD_AUTOMATION_KINDS } from "@/lib/routes";
import { canDm, supportsCommentAutomation } from "./comment-dm";
import { FLOW_PLATFORMS } from "./chat-flow";
import { isChatLink, LINK_PLATFORMS } from "./links";
import { SEQUENCE_PLATFORMS } from "./sequence";
import type { SequenceTemplate } from "./sequences-section";
import { isFollowupPlatform } from "./quiet-leads";
import { FOLLOWUP_SEQUENCE_NAME, loadFollowupSettings } from "./quiet-leads-store";
import { oneAnswerKind, ownerAnswerFrom } from "./suggestions";
import { loadAutomationWeeks, quietLeadsThisWeek } from "./week-data";
import {
  automationsWeekCounts,
  automationsWeekLine,
  WEEK_MS,
  weekLine,
  type AutomationWeek,
} from "./week";

/** /automations/<kind>: the old tabs' addresses (and the older "comments"). */
export function isAutomationKind(value: string): boolean {
  return (OLD_AUTOMATION_KINDS as readonly string[]).includes(value);
}

/** Messages of the week looked at for the Inbox suggestions, at most. */
const WEEK_MAX = 2000;

/**
 * Automations, its own page (T77; no tabs since board "RAutomationsNoTabs", 10 Dec; out of Teach
 * Waggle since board "RAutomationsPage", approved 11 Dec): the chat area and My automations,
 * every kind in one list. Everything is read once here; the screen switches between the chat,
 * the list and "Build one step by step" in the browser.
 */
export async function AutomationsView({
  pause,
  followupsOn = false,
  businessType,
}: {
  /** After paying for follow-ups (Playbook round 2): its editor opens switched on, to check. */
  followupsOn?: boolean;
  /** The pause (the same choices as Teach → Overview, "Only automations" first). */
  pause?: React.ReactNode;
  /** The business type key from the business profile (setup's kinds); null: unknown. */
  businessType?: (profile: string) => string | null;
}) {
  const tenant = await getCurrentTenant();
  const supabase = await createServerSupabase();
  const [{ data: rows }, user] = await Promise.all([
    supabase
      .from("social_accounts")
      .select("platform, username, zernio_account_id")
      .eq("tenant_id", tenant.id)
      .eq("status", "active")
      .order("created_at"),
    getCurrentUser(),
  ]);
  const all = (rows ?? []).map((a) => ({
    zernioId: a.zernio_account_id,
    platform: a.platform,
    username: a.username,
  }));
  const canEdit = can(tenant.role, "brand.settings");

  let comments: CommentAutomation[] = [];
  const weekLines: Record<string, string> = {};
  let flows: ChatFlow[] = [];
  let sequences: Sequence[] = [];
  const templates: Record<string, SequenceTemplate[]> = {};
  let unavailable = false;
  // My automations' "This week · 18 got details by DM · …" line (board "RAutomationsPage").
  const weekCounts: { automation: CommentAutomation; week: AutomationWeek }[] = [];
  if (tenant.zernioProfileId) {
    try {
      const social = getSocialProvider();
      const opts = { profileId: tenant.zernioProfileId, signal: AbortSignal.timeout(10_000) };
      [comments, flows, sequences] = await Promise.all([
        social.listCommentAutomations(opts),
        social.listWorkflows(opts),
        // The follow-ups' own sequences live on their card, not in this list.
        social
          .listSequences(opts)
          .then((list) => list.filter((s) => s.name !== FOLLOWUP_SEQUENCE_NAME)),
      ]);
      // Automations round 2 (approved 9 Dec): each one's week, from Zernio's run logs. One that
      // can't be read keeps its old line.
      const now = new Date();
      const weeks = await loadAutomationWeeks(social, comments, now);
      for (const a of comments) {
        const week = weeks.get(a.id);
        if (week) {
          weekLines[a.id] = weekLine(a, week, now);
          weekCounts.push({ automation: a, week });
        }
      }
      // WhatsApp follow-ups a day or more later need an approved template (≤ 1 placeholder):
      // for Sequences and for following up quiet leads.
      await Promise.all(
        all
          .filter((x) => x.platform === "whatsapp")
          .map(async (a) => {
            const list = await social
              .listWhatsAppTemplates({ accountId: a.zernioId, signal: AbortSignal.timeout(10_000) })
              .catch(() => []);
            templates[a.zernioId] = list
              .filter((t) => t.status === "APPROVED" && t.variables <= 1)
              .map((t) => ({
                name: t.name,
                language: t.language,
                variables: t.variables,
                body: t.body,
              }));
          }),
      );
    } catch (error) {
      Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "automations" } });
      unavailable = true;
    }
  }

  const db = getServiceClient();
  const [
    followups,
    followupsIncluded,
    suggestions,
    drafts,
    aiCapped,
    { data: profile },
    holds,
    quietLeads,
  ] = await Promise.all([
    loadFollowupSettings(db, tenant.id),
    planAllowsFollowUps(db, tenant.id),
    canEdit && !unavailable
      ? loadInboxSuggestions(tenant.id, all, comments, businessType).catch((error) => {
          Sentry.captureException(error, {
            extra: { tenantId: tenant.id, step: "automations:suggestions" },
          });
          return [] as InboxSuggestion[];
        })
      : Promise.resolve([] as InboxSuggestion[]),
    // Part 2: chat drafts (made in the chat, never turned on), the AI cap for the chat's box,
    // and the business type for "Comment a word, get a DM".
    loadDraftIds(db, tenant.id).catch(() => new Set<string>()),
    canEdit ? aiCapReached(db, tenant.id) : Promise.resolve(false),
    db
      .from("tenants")
      .select("business_profile, menu_photo_path")
      .eq("id", tenant.id)
      .maybeSingle(),
    // Part 3: why Waggle switched some off (their cards say so).
    loadHolds(db, tenant.id).catch(() => [] as Hold[]),
    quietLeadsThisWeek(db, tenant.id, new Date()).catch(() => 0),
  ]);

  // Link flows (T77d) keep their ig.me / m.me link as the description; the rest are chat flows.
  const links = flows.filter((f) => isChatLink(f.description));
  const qr: Record<string, string> = Object.fromEntries(
    await Promise.all(
      links.map(
        async (f) =>
          [f.id, await QRCode.toString(f.description, { type: "svg", margin: 1 })] as const,
      ),
    ),
  );
  const cards = toCards({
    comments,
    weekLines,
    flows: flows.filter((f) => !isChatLink(f.description)),
    links,
    sequences,
    drafts,
    holds: holdsByKey(holds),
  });
  const followupSettings = followups && {
    enabled: followups.enabled,
    waitHours: Math.round(followups.waitMinutes / 60),
    message: followups.message,
    template: followups.whatsappTemplate
      ? `${followups.whatsappTemplate.name}|${followups.whatsappTemplate.language}|${followups.whatsappTemplate.variables}`
      : null,
  };
  const fullName: unknown = user.user_metadata?.full_name;
  const first = typeof fullName === "string" ? fullName.trim().split(/\s+/)[0] : "";
  const firstName = first ? first.slice(0, 40) : null;

  return (
    <AutomationsScreen
      pause={pause}
      weekLine={automationsWeekLine(automationsWeekCounts(weekCounts, quietLeads))}
      firstName={firstName}
      suggestions={suggestions}
      cards={cards}
      comments={comments}
      accounts={{
        comment: all.filter((a) => supportsCommentAutomation(a.platform)),
        flow: all.filter((a) => FLOW_PLATFORMS.has(a.platform)),
        link: all.filter((a) => LINK_PLATFORMS.has(a.platform)),
        sequence: all.filter((a) => SEQUENCE_PLATFORMS.has(a.platform)),
      }}
      templates={templates}
      qr={qr}
      followups={{
        included: followupsIncluded,
        settings: followupSettings,
        platforms: [...new Set(all.map((a) => a.platform).filter(isFollowupPlatform))],
        line: followupsLine(followupSettings?.waitHours ?? 20),
      }}
      canEdit={canEdit}
      unavailable={unavailable}
      startFollowups={followupsOn}
      aiCapped={aiCapped}
      oneAnswer={oneAnswerKind(businessType?.(profile?.business_profile ?? "") ?? null)}
      menuPhoto={pictureUrl(profile?.menu_photo_path)}
    />
  );
}

/**
 * "From your Inbox this week": the last 7 days' comments and DMs, counted (never logged or kept),
 * the business type, and the owner's checked Business info answer.
 */
async function loadInboxSuggestions(
  tenantId: string,
  accounts: { platform: string }[],
  existing: CommentAutomation[],
  businessType: ((profile: string) => string | null) | undefined,
): Promise<InboxSuggestion[]> {
  const db = getServiceClient();
  const since = new Date(Date.now() - WEEK_MS).toISOString();
  const [{ data: items }, { data: kb }, { data: tenant }] = await Promise.all([
    db
      .from("inbound_items")
      .select("id, text, kind, category, sender_key, author_name")
      .eq("tenant_id", tenantId)
      .gte("received_at", since)
      .limit(WEEK_MAX),
    db
      .from("kb_entries")
      .select("title, content")
      .eq("tenant_id", tenantId)
      .eq("needs_check", false)
      .limit(500),
    db.from("tenants").select("business_profile").eq("id", tenantId).maybeSingle(),
  ]);
  const type = businessType?.(tenant?.business_profile ?? "") ?? null;
  const kind = oneAnswerKind(type);
  return inboxSuggestions({
    messages: (items ?? []).map((i) => ({
      text: i.text ?? "",
      kind: i.kind,
      category: i.category,
      sender: i.sender_key ?? i.author_name ?? i.id,
    })),
    kind,
    businessType: type,
    answer: ownerAnswerFrom(kind, kb ?? []),
    dmPlatform: accounts.find((a) => canDm(a.platform))?.platform ?? null,
    existing,
  });
}
