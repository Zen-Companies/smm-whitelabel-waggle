import "server-only";
import { orgOnFree } from "@/features/billing";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { platformLabel } from "@/lib/social/platforms";
import type { ServiceClient } from "@/lib/supabase/service";
import { chatSavedOf } from "./chat";
import { knownFacts, type KbRow } from "./chat-fields";
import { loadAnswerQueue } from "./answer-queue";
import { waitingFinding, type WaitingFinding } from "./engagement-path";
import { firstPostDestinations } from "./first-post";
import type { BusinessFact } from "./first-post-prompt";
import { storedProfile } from "./profile";
import { parseReadAnswers, wantTag, type ReadTag } from "./quiet-path";
import { customKindFromProfile, kindFromProfile, kindOf } from "./starter";

// What the first post's screens need (quiet accounts, part 2), read with the service role after
// the caller checked the role.

export interface FirstPostDestination {
  id: string;
  platform: string;
  label: string;
  username: string | null;
}

export interface LivePost {
  id: string;
  text: string;
  media: { url: string; type: "image" | "video" } | null;
  /** posts.status: queued, publishing, published, partial, failed… */
  status: string;
  /** The post's link on the platform, once known. */
  url: string | null;
  platform: string;
  error: string | null;
}

export interface FirstPostScreen {
  /** The business's id: keys the page's cached idea drafts. */
  businessId: string;
  brandName: string;
  namePending: boolean;
  kindKnown: boolean;
  hasPlace: boolean;
  tag: ReadTag;
  /** On the no-card start. */
  noCard: boolean;
  /**
   * Part 3 (combined onboarding, QUIET_PATH_ENABLED): Walter's lane 3 look (step bar, dots) and
   * Q4's "Next fix: your DMs" row.
   */
  combined: boolean;
  /** What can still be answered now (Q4's row); null: nothing, or not combined. */
  waiting: WaitingFinding | null;
  destinations: FirstPostDestination[];
  /** Every connected platform (for "+ Add" on the others). */
  connected: string[];
  /** The first post, once sent (a reload after Post now lands on step 4). */
  posted: LivePost | null;
}

const PLACE_FIELDS = new Set(["address", "area"]);

interface TenantRow {
  name: string;
  name_pending: boolean;
  business_profile: string | null;
  setup_chat: unknown;
  ai_profile: unknown;
  read_answers: unknown;
  first_free_post_at: string | null;
  first_post_id: string | null;
}

async function loadTenant(db: ServiceClient, tenantId: string): Promise<TenantRow> {
  const { data, error } = await db
    .from("tenants")
    .select(
      "name, name_pending, business_profile, setup_chat, ai_profile, read_answers, first_free_post_at, first_post_id",
    )
    .eq("id", tenantId)
    .single();
  if (error) throw new Error(`first post tenant lookup failed: ${error.message}`);
  return data;
}

/** The kind the business told Waggle (or Waggle found), as words, or null. */
function kindWords(t: TenantRow): string | null {
  const profile = t.business_profile ?? "";
  const saved = kindFromProfile(profile);
  if (saved) return saved.key === "other" ? customKindFromProfile(profile) || null : saved.label;
  const chat = kindOf(chatSavedOf(t.setup_chat).kind);
  if (chat && chat.key !== "other") return chat.label;
  const guessed = kindOf(storedProfile(t.ai_profile)?.kind);
  return guessed && guessed.key !== "other" ? guessed.label : null;
}

async function loadFactRows(db: ServiceClient, tenantId: string) {
  const { data } = await db
    .from("kb_entries")
    .select("id, title, content, found_kind, found_source, needs_check")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: true })
    .limit(200);
  return knownFacts((data ?? []) as KbRow[]).filter((f) => f.field !== "answer");
}

/**
 * The facts the business gave (kind, address, area, hours, contact, prices): the only facts
 * Worker Bee may use besides the owner's line (rule 8). Never the answers to customers.
 */
/** Lane 3's B3: the business's first post went out (or is going). */
export async function firstPostIsLive(db: ServiceClient, tenantId: string): Promise<boolean> {
  const { data: t } = await db.from("tenants").select("first_post_id").eq("id", tenantId).single();
  if (!t?.first_post_id) return false;
  const post = await loadLivePost(db, tenantId, t.first_post_id);
  return !!post && post.status !== "failed" && post.status !== "cancelled";
}

export async function loadBusinessFacts(
  db: ServiceClient,
  tenantId: string,
): Promise<{ businessName: string; facts: BusinessFact[] }> {
  const [t, rows] = await Promise.all([loadTenant(db, tenantId), loadFactRows(db, tenantId)]);
  const kind = kindWords(t);
  return {
    businessName: t.name_pending ? "the business" : t.name,
    facts: [
      ...(kind ? [{ label: "Kind of business", value: kind }] : []),
      ...rows.slice(0, 12).map((f) => ({ label: f.label, value: f.value.slice(0, 400) })),
    ],
  };
}

export async function loadConnected(db: ServiceClient, tenantId: string) {
  const { data } = await db
    .from("social_accounts")
    .select("id, platform, username, created_at, status")
    .eq("tenant_id", tenantId)
    .eq("status", "active");
  return (data ?? []).map((a) => ({
    id: a.id,
    platform: a.platform,
    username: a.username,
    createdAt: a.created_at,
  }));
}

interface PlatformResult {
  platform?: string;
  status?: string;
  url?: string | null;
}

/** The post sent from step 3, as step 4 shows it. Null when it isn't there. */
export async function loadLivePost(
  db: ServiceClient,
  tenantId: string,
  postId: string,
): Promise<LivePost | null> {
  const { data } = await db
    .from("posts")
    .select("id, content, media, status, platform_results, target_account_ids, last_error")
    .eq("id", postId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (!data) return null;
  const files = Array.isArray(data.media) ? (data.media as { url?: string; type?: string }[]) : [];
  const first = files.find((m) => typeof m?.url === "string");
  const results = Array.isArray(data.platform_results)
    ? (data.platform_results as PlatformResult[])
    : [];
  const { data: account } = await db
    .from("social_accounts")
    .select("platform")
    .eq("tenant_id", tenantId)
    .in("id", data.target_account_ids)
    .limit(1)
    .maybeSingle();
  return {
    id: data.id,
    text: data.content,
    media: first?.url ? { url: first.url, type: first.type === "video" ? "video" : "image" } : null,
    status: data.status,
    url:
      results.find((r) => typeof r.url === "string" && r.url.startsWith("https://"))?.url ?? null,
    platform: account?.platform ?? results[0]?.platform ?? "facebook",
    error: data.status === "failed" ? data.last_error : null,
  };
}

export async function loadFirstPostScreen(
  db: ServiceClient,
  tenant: { id: string; organizationId: string },
): Promise<FirstPostScreen> {
  const combined = quietPathEnabled();
  const [t, rows, accounts, noCard] = await Promise.all([
    loadTenant(db, tenant.id),
    loadFactRows(db, tenant.id),
    loadConnected(db, tenant.id),
    orgOnFree(db, tenant.organizationId),
  ]);
  const posted = t.first_post_id ? await loadLivePost(db, tenant.id, t.first_post_id) : null;
  const now = new Date();
  const waiting = combined
    ? waitingFinding(
        (await loadAnswerQueue(db, tenant.id, now).catch(() => [])).map((q) => ({
          receivedAt: q.receivedAt,
          text: q.text,
          hasDraft: !!q.draft,
        })),
        now,
      )
    : null;
  const answers = parseReadAnswers(t.read_answers);
  return {
    businessId: tenant.id,
    brandName: t.name_pending ? "" : t.name,
    namePending: t.name_pending,
    kindKnown: kindWords(t) !== null,
    hasPlace: rows.some((f) => PLACE_FIELDS.has(f.field)),
    tag: wantTag(answers, { postsFound: null, messagesFound: 0, followers: null }).tag,
    noCard,
    combined,
    waiting,
    destinations: firstPostDestinations(accounts, noCard).map((a) => ({
      id: a.id,
      platform: a.platform,
      label: platformLabel(a.platform),
      username: a.username,
    })),
    connected: [...new Set(accounts.map((a) => a.platform))],
    // A post that failed isn't "live": step 3 offers Try again instead.
    posted: posted && posted.status !== "failed" && posted.status !== "cancelled" ? posted : null,
  };
}
