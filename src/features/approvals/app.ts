import "server-only";
import { notFound } from "next/navigation";
import { loadInboxCountdownWords } from "@/features/billing";
import { isEmailPlatform, personIgnoredAt } from "@/features/inbox";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { loadTenantAiSpend } from "@/lib/llm/spend";
import { inboxRules } from "@/lib/social/platforms";
import { createServerSupabase } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { allowanceNotice } from "./allowance-notice";
import { parseAttachments, previewIndex } from "./attachments";
import { loadConversation, tabForStatus } from "./conversation-data";
import { REPLY_MAX, UNDO_WINDOW_MS } from "./decisions";
import {
  ANSWERED_FILTERS,
  answeredBy,
  countInboxTabs,
  heldReason,
  INBOX_TABS,
  inboxHeadline,
  loadEntries,
  loadInboxConversations,
  loadNextPost,
  loadTodayActivity,
  loadTodaySummary,
  NEEDS_OWNER,
  todayLine,
  type AnsweredBy,
  type InboxConversation,
  type InboxEntry,
  type InboxTab,
} from "./inbox-data";
import { connectTarget, emptyListLine, inboxEmptyState } from "./inbox-empty";
import { DEFAULT_FILTERS, GROUP_LABELS } from "./inbox-groups";
import { inboxRow } from "./inbox-row";
import { itemCard } from "./item-card";
import { draftReason, reasonChip } from "./reason-chip";
import { whatsappWindowClosed } from "./whatsapp-window";

// The Inbox for the phone app's endpoint (features/mobile): what its screens show, as plain data,
// read with the website's own loaders and laid out with the website's own functions. The website
// uses index.ts. The list is the one For you, Answered and Hidden show with no search or filters:
// the same 100 rows.

/** One tab of the Inbox: its headline, tabs and rows (InboxView with no search or filters). */
export async function loadInboxList(input: { tab: InboxTab; by?: AnsweredBy | "all" }) {
  const { tab } = input;
  const by = tab === "answered" ? (input.by ?? "all") : "all";
  const tenant = await getCurrentTenant();
  const supabase = await createServerSupabase();
  const timeZone = await viewerTimeZone();
  const now = new Date();
  const filters = DEFAULT_FILTERS;
  const [
    rows,
    counts,
    { data: accountRows },
    { data: settings },
    spend,
    today,
    nextPost,
    countdown,
  ] = await Promise.all([
    loadInboxConversations(supabase, tenant.id, { tab, filters, now, postIds: null }),
    countInboxTabs(supabase, tenant.id, filters.customersOnly),
    supabase.from("social_accounts").select("platform").eq("tenant_id", tenant.id),
    supabase.from("tenants").select("replies_paused, setup_done_at").eq("id", tenant.id).single(),
    loadTenantAiSpend(getServiceClient(), tenant.id, now),
    loadTodaySummary(supabase, tenant.id, now, timeZone),
    loadNextPost(supabase, tenant.id),
    // For you's DM countdown, in words, without the way to a plan (Playbook round 2).
    tab === "for_you" ? loadInboxCountdownWords(tenant.id, NEEDS_OWNER, timeZone) : null,
  ]);
  const entries: InboxConversation[] =
    by === "all" ? rows : rows.filter((e) => answeredBy(e) === by);
  const byCounts = new Map<string, number>([["all", rows.length]]);
  for (const e of rows) {
    const who = answeredBy(e);
    if (who) byCounts.set(who, (byCounts.get(who) ?? 0) + 1);
  }
  const groupCounts = new Map<string, number>();
  for (const r of entries) groupCounts.set(r.group, (groupCounts.get(r.group) ?? 0) + 1);
  // Needs you now → Ready to approve → Also for you, each with its count (For you, by priority).
  const grouped = tab === "for_you" && filters.sort === "priority";
  const empty = inboxEmptyState({
    accounts: accountRows?.length ?? 0,
    tab,
    searching: false,
    filterCount: 0,
    updatesView: false,
    by,
    rows: entries.length,
    open: false,
  });
  return {
    tab,
    by,
    headline: inboxHeadline(today.forYou),
    /** The gray line under it; empty with nothing to say. */
    todayLine: todayLine(today),
    tabs: INBOX_TABS.map((t) => ({ key: t.key, label: t.label, count: counts[t.key] })),
    /** Answered: all, or by who answered. */
    answeredFilters:
      tab === "answered"
        ? ANSWERED_FILTERS.map((f) => ({ ...f, count: byCounts.get(f.key) ?? 0 }))
        : null,
    /** "Replies are paused. Nothing is sent until you turn them back on in Teach Waggle." */
    paused: !!settings?.replies_paused,
    allowance: allowanceNotice(spend),
    /** For you: "2 DMs close today · 3 h left on the first", red under an hour. Ask again at
     * `refreshAt`, when its words change. */
    countdown,
    /** The bee where the list would be; null when the list has rows or its own line. */
    empty,
    emptyLine:
      entries.length === 0 && !empty ? emptyListLine({ tab, by, updatesView: false }) : null,
    /** "Connect an account" (empty: "connect"). */
    canConnect: can(tenant.role, "accounts.manage"),
    connectHref: connectTarget(!!settings?.setup_done_at),
    /** For you with nothing waiting: what Waggle did today. */
    activity:
      empty === "caught-up" ? await loadTodayActivity(supabase, tenant.id, now, 5, timeZone) : [],
    rows: entries.map((e, i) => ({
      itemId: e.itemId,
      groupKey: e.groupKey,
      kind: e.kind,
      platform: e.platform,
      /** A heading over the first row of each group, with its count. */
      heading:
        grouped && (i === 0 || entries[i - 1].group !== e.group)
          ? { label: GROUP_LABELS[e.group], count: groupCounts.get(e.group) ?? 0 }
          : null,
      ...inboxRow(e, e, now),
    })),
    nextPost,
  };
}

/**
 * One message, as the Inbox opens it: the conversation and the card under it. A message of another
 * of the login's businesses says which one (the website switches to it), and nothing of it.
 */
export async function loadInboxItem(itemId: string) {
  const tenant = await getCurrentTenant();
  const supabase = await createServerSupabase();
  const [entry] = await loadEntries(supabase, tenant.id, { itemIds: [itemId] });
  if (!entry) return { elsewhere: await brandOf(supabase, itemId) };
  // The row it leads, when it leads one in its tab (Inbox by sender, 26 Nov).
  const rows = await loadInboxConversations(supabase, tenant.id, {
    tab: tabForStatus(entry.status),
    filters: DEFAULT_FILTERS,
    postIds: null,
  });
  const meta = rows.find((r) => r.itemId === entry.itemId);
  const held = entry.status === "escalated" || entry.status === "failed";
  const personKind = entry.kind === "dm" || entry.kind === "comment";
  const [reason, conversation, ignoredAt, seenAt] = await Promise.all([
    held ? heldReason(supabase, entry.itemId, entry.status) : null,
    loadConversation(supabase, tenant.id, entry.itemId),
    personKind ? personIgnoredAt(supabase, tenant.id, entry.itemId) : null,
    meta
      ? supabase
          .from("inbox_reads")
          .select("seen_at")
          .eq("tenant_id", tenant.id)
          .eq("user_id", tenant.userId)
          .eq("group_key", meta.groupKey)
          .maybeSingle()
          .then(({ data }) => data?.seen_at ?? null)
      : null,
  ]);
  const card = itemCard(entry, {
    automated: !!meta?.automated,
    reason,
    whatsappClosed: whatsappWindowClosed(entry),
  });
  return {
    elsewhere: null,
    tab: tabForStatus(entry.status),
    item: shownItem(entry),
    email: isEmailPlatform(entry.platform),
    card,
    /** Why it came to the owner (Only you can answer's chip), for a held message. */
    chip: held ? reasonChip(entry) : null,
    /** Why the reply waited for the owner, over a reply to approve. */
    draftReason: card === "approval" ? draftReason(entry) : null,
    /** heldReason(): the reason code for the held card. */
    reason,
    /** The photo the inbox offers to preview (attachmentPreviewUrl's index). */
    preview: previewIndex(entry.platform, parseAttachments(entry.attachments ?? [])),
    /** Viewers read the conversation; the card's controls are for people who answer (T55). */
    canAnswer: can(tenant.role, "replies.approve"),
    /** One reply per conversation (26 Nov): how many of the sender's messages it answers. */
    answers: entry.kind === "dm" && meta ? Math.max(1, meta.waiting) : 1,
    thread: conversation?.thread ?? [
      {
        key: entry.itemId,
        from: "customer" as const,
        text: entry.text,
        at: entry.receivedAt,
        itemId: entry.itemId,
      },
    ],
    context: conversation?.context ?? null,
    /** "3 new" in the conversation, since this person last opened it. */
    newCount: meta?.automated ? 0 : (meta?.newMessages ?? 0),
    newSince: seenAt,
    groupKey: meta?.groupKey ?? null,
    /** Ignore a person (9 Dec): DMs and comments, by Owners and Admins. */
    person: personKind ? { ignoredAt, canIgnore: can(tenant.role, "brand.settings") } : null,
    /**
     * The longest reply the website's own cards take (approval-card, held-card): the platform's
     * limit when it's shorter. And how long Undo stays after Send.
     */
    replyMax: Math.min(REPLY_MAX, inboxRules(entry.platform).replyMax ?? REPLY_MAX),
    undoMs: UNDO_WINDOW_MS,
  };
}

/**
 * The message as the item's screens show it: everything the Inbox renders or chooses a card by.
 * Not the sorting's own details (which classifier, how sure it was): nothing an owner is shown.
 */
function shownItem(e: InboxEntry & { status: string }) {
  return {
    itemId: e.itemId,
    kind: e.kind,
    platform: e.platform,
    status: e.status,
    authorName: e.authorName,
    text: e.text,
    receivedAt: e.receivedAt,
    category: e.category,
    /** The reply, and why it came to the owner (the held card says it). */
    draft: e.draft,
    attempts: e.attempts,
    dmWindowClosesAt: e.dmWindowClosesAt,
    subject: e.subject ?? null,
    call: e.call ?? null,
    dmRepliesLeft: e.dmRepliesLeft ?? null,
    permalink: e.permalink,
    hiddenOnPlatformAt: e.hiddenOnPlatformAt,
    reviewRecommends: e.reviewRecommends,
    reviewRating: e.reviewRating ?? null,
    answeredOnPlatformAt: e.answeredOnPlatformAt ?? null,
    attachments: e.attachments ?? [],
    accountActive: e.accountActive ?? true,
    ignoredPerson: e.ignoredPerson ?? false,
  };
}

/** The login's other business that has this message (RLS shows only theirs), or not found. */
async function brandOf(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  itemId: string,
): Promise<{ organizationId: string | null; brandId: string; brandName: string }> {
  const { data: other } = await supabase
    .from("inbound_items")
    .select("tenant_id")
    .eq("id", itemId)
    .maybeSingle();
  if (!other) notFound();
  const { data: brand } = await supabase
    .from("tenants")
    .select("name, organization_id")
    .eq("id", other.tenant_id)
    .maybeSingle();
  return {
    /** The organization to open first: a business opens inside its organization. */
    organizationId: brand?.organization_id ?? null,
    brandId: other.tenant_id,
    brandName: brand?.name ?? "",
  };
}

// The Inbox's and Today's own actions, with what each takes. Named one by one: autonomy, pause,
// auto-hide, templates and "Move to For you" aren't the phone app's.
export {
  hideSpamAction,
  markHandledAction,
  notSpamAction,
  replyPubliclyAction,
  retryItemAction,
  sendAllReadyAction,
  sendingProgressAction,
  undoApprovalAction,
  unhideAction,
} from "./actions";
export { attachmentPreviewUrl } from "./attachment-preview";
export { voicemailUrlAction } from "./call-actions";
export { ignorePersonAction, unignorePersonAction } from "./ignore-person-actions";
export { markConversationSeen } from "./inbox-row-actions";
