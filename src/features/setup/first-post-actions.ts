"use server";

import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { orgOnFree } from "@/features/billing";
import {
  createPost,
  isUploadedImageUrl,
  isUploadedVideoUrl,
  POST_TEXT_MAX,
  uploadPostPhoto,
} from "@/features/publishing";
import { BRAND_NAME_MAX, getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import { BUSINESS_PROFILE_MAX } from "@/lib/classifier/business-context";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { getLlmClientOrNull } from "@/lib/llm";
import { getSocialProvider, resolveSocialProviderMode } from "@/lib/social";
import { platformLabel } from "@/lib/social/platforms";
import { textLimitFor } from "@/features/publishing/client";
import type { Json } from "@/lib/supabase/database.types";
import { markOnboardingDone } from "@/lib/setup/onboarding";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { chatSavedOf } from "./chat";
import { fieldValue } from "./chat-fields";
import { storeBusinessFact } from "./fact-store";
import {
  CONSENT_NEEDED,
  firstPostDestinations,
  becomesFirstPost,
  freePostDecision,
  IDEA_MAX,
  LISTED_POST_PLATFORMS,
  mediaProblem,
  mediaRule,
  needsConsentFor,
  pagePhotos,
  pagePhotosShown,
  type PagePhoto,
} from "./first-post";
import { IDEA_DRAFTS, pageCaptions, type IdeaDraft } from "./first-post-ideas";
import { writeIdeaDrafts, type IdeasRunResult } from "./first-post-ideas-run";
import { loadBusinessFacts, loadConnected, loadLivePost, type LivePost } from "./first-post-data";
import { WRITE_MODES } from "./first-post-prompt";
import { writeFirstPost, type FirstPostRunResult } from "./first-post-run";
import { copyPagePhoto } from "./page-photo";
import { parseReadAnswers, wantTag } from "./quiet-path";
import { BUSINESS_KINDS, CUSTOM_KIND_MAX, kindFromProfile, profileText } from "./starter";

// Quiet accounts, part 2 (board approved 4 Dec): steps 2 to 4 of the first post. Only with
// QUIET_PATH_ENABLED on. Every action checks the role first (an action is reachable without its
// button), writes with the service role after it, and audits what the owner did (rule 11): ids,
// choices and counts only, never what the owner typed (rule 10). Posts go through the normal
// posting path (createPost → SocialProvider), never to Zernio directly (rule 1).

const OFF = "This isn’t available yet.";

async function tenantFor(ability: "posts.write" | "brand.settings") {
  if (!quietPathEnabled()) return null;
  return getTenantFor(ability);
}

// --- Step 2: the missing fact ----------------------------------------------------------------------

const KIND_KEYS = BUSINESS_KINDS.map((k) => k.key) as [string, ...string[]];

const factSchema = z.discriminatedUnion("ask", [
  z.object({ ask: z.literal("name"), name: z.string().trim().min(1).max(BRAND_NAME_MAX) }),
  z.object({
    ask: z.literal("kind"),
    kind: z.enum(KIND_KEYS),
    words: z.string().trim().max(CUSTOM_KIND_MAX).optional(),
  }),
  z.object({ ask: z.literal("place"), value: z.string().max(400) }),
]);

/**
 * The fact the post needed, saved where setup's chat keeps it (so reply setup won't ask again):
 * the name on the business, the kind at the top of its description, the place as its Address.
 */
export async function saveFirstPostFact(input: unknown): Promise<{ error?: string }> {
  const parsed = factSchema.safeParse(input);
  if (!parsed.success) return { error: "That doesn’t look right. Try again." };
  const tenant = await tenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const db = getServiceClient();
  const a = parsed.data;
  if (a.ask === "place") {
    const value = fieldValue("address", a.value);
    if (!value) return { error: "That doesn’t look like a place. Try again, or Skip." };
    const saved = await storeBusinessFact(
      { tenantId: tenant.id, userId: tenant.userId },
      { field: "address", value, entryId: null, from: "first_post" },
    );
    return saved.error ? { error: saved.error } : {};
  }
  if (a.ask === "name") {
    const { error } = await db
      .from("tenants")
      .update({ name: a.name, name_pending: false, name_guessed_from: null })
      .eq("id", tenant.id);
    if (error) return { error: "Couldn’t save. Try again." };
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "brand_named",
      actor: tenant.userId,
      details: { from: "first_post" },
    });
    return {};
  }
  // The kind leads the business description (as setup's chat writes it) and is saved as the
  // chat's answer, without moving where setup opens.
  const { data: t } = await db
    .from("tenants")
    .select("business_profile, setup_chat")
    .eq("id", tenant.id)
    .single();
  const before = t?.business_profile ?? "";
  const rest = kindFromProfile(before) ? before.split("\n").slice(1).join("\n") : before;
  const words = a.kind === "other" ? (a.words ?? "") : "";
  const { error } = await db
    .from("tenants")
    .update({
      business_profile: profileText(a.kind, rest, BUSINESS_PROFILE_MAX, words),
      setup_chat: { ...chatSavedOf(t?.setup_chat), kind: a.kind, kindWords: words } as Json,
    })
    .eq("id", tenant.id);
  if (error) return { error: "Couldn’t save. Try again." };
  await writeAudit(db, {
    tenantId: tenant.id,
    action: "business_kind_saved",
    actor: tenant.userId,
    details: { from: "first_post", kind: a.kind },
  });
  return {};
}

/** Skip on the missing fact: nothing saved, only that it was skipped. */
export async function skipFirstPostFact(input: unknown): Promise<void> {
  const parsed = z.object({ ask: z.enum(["name", "kind", "place"]) }).safeParse(input);
  const tenant = parsed.success ? await tenantFor("brand.settings") : null;
  if (!tenant || !parsed.success) return;
  await writeAudit(getServiceClient(), {
    tenantId: tenant.id,
    action: "first_post_fact_skipped",
    actor: tenant.userId,
    details: { ask: parsed.data.ask },
  });
}

// --- Step 2: a photo or video ------------------------------------------------------------------------

/**
 * The account the first post goes to first (any platform since onboarding fix 2), with the rule
 * for its photo or video across every destination.
 */
async function firstAccount(db: ServiceClient, tenant: { id: string; organizationId: string }) {
  const [accounts, noCard] = await Promise.all([
    loadConnected(db, tenant.id),
    orgOnFree(db, tenant.organizationId),
  ]);
  const destinations = firstPostDestinations(accounts, noCard);
  const first = destinations[0];
  if (!first) return null;
  const rule = mediaRule(destinations.map((d) => d.platform));
  const platforms = destinations.map((d) => d.platform);
  const { data } = await db
    .from("social_accounts")
    .select("zernio_account_id")
    .eq("id", first.id)
    .eq("tenant_id", tenant.id)
    .single();
  return data
    ? { ...first, zernioAccountId: data.zernio_account_id, noCard, rule, platforms }
    : null;
}

async function listPagePhotos(zernioAccountId: string): Promise<PagePhoto[]> {
  const { posts } = await getSocialProvider().listAccountPosts({
    accountId: zernioAccountId,
    limit: 25,
    signal: AbortSignal.timeout(15_000),
  });
  return pagePhotos(posts);
}

/**
 * "From your page": up to 6 photos from the page's recent posts. None (and the box hidden) where
 * the platform can't list its posts or the post needs a video (TikTok): pagePhotosShown.
 */
export async function loadPagePhotos(): Promise<{ photos: PagePhoto[] }> {
  const tenant = await tenantFor("posts.write");
  if (!tenant) return { photos: [] };
  try {
    const account = await firstAccount(getServiceClient(), tenant);
    if (!account || !pagePhotosShown(account.platform, account.rule)) return { photos: [] };
    return { photos: await listPagePhotos(account.zernioAccountId) };
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId: tenant.id, step: "first_post_photos" } });
    return { photos: [] };
  }
}

/**
 * The photo picked from the page, on Write it for me: listed again here (the browser only names
 * the post), downloaded, and uploaded as our own media (the platform's links expire).
 */
export async function copyPagePhotoAction(
  input: unknown,
): Promise<{ url: string } | { error: string }> {
  const parsed = z.object({ postId: z.string().min(1).max(200) }).safeParse(input);
  if (!parsed.success) return { error: "Pick the photo again." };
  const tenant = await tenantFor("posts.write");
  if (!tenant) return { error: NOT_ALLOWED };
  const db = getServiceClient();
  try {
    const account = await firstAccount(db, tenant);
    const photo =
      account && pagePhotosShown(account.platform, account.rule)
        ? (await listPagePhotos(account.zernioAccountId)).find((p) => p.id === parsed.data.postId)
        : null;
    if (!photo) return { error: "That photo isn’t on your page any more. Pick another." };
    const copied = await copyPagePhoto(
      { social: getSocialProvider() },
      { picture: photo.picture, signal: AbortSignal.timeout(30_000) },
    );
    if ("url" in copied) {
      await writeAudit(db, {
        tenantId: tenant.id,
        action: "first_post_photo_copied",
        actor: tenant.userId,
        details: { accountId: account?.id ?? null },
      });
    }
    return copied;
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId: tenant.id, step: "first_post_copy" } });
    return { error: "That photo couldn’t be copied. Pick another, or upload one." };
  }
}

/**
 * Upload a photo through the Posts uploader (its types and size limits per platform). Videos go
 * the composer's way too: straight to storage from the browser (prepareVideoUpload).
 */
export async function uploadFirstPostPhoto(
  formData: FormData,
): Promise<{ url: string } | { error: string }> {
  if (!quietPathEnabled()) return { error: OFF };
  return uploadPostPhoto(formData);
}

// --- Step 2: Need an idea? ---------------------------------------------------------------------------

/** The longest post every destination takes (Bluesky 300, LinkedIn 3,000; at most the composer's). */
async function textMaxFor(db: ServiceClient, tenant: { id: string; organizationId: string }) {
  try {
    const account = await firstAccount(db, tenant);
    return account ? textLimitFor(account.platforms, POST_TEXT_MAX) : POST_TEXT_MAX;
  } catch {
    return POST_TEXT_MAX;
  }
}

const ideasSchema = z.object({
  more: z.boolean(),
  /** Titles already shown, so "Show 3 more" brings new ones. */
  avoid: z.array(z.string().trim().min(1).max(80)).max(IDEA_DRAFTS * 2),
});

export type IdeasState =
  | { ok: true; drafts: IdeaDraft[] }
  /** `own`: Worker Bee can't suggest (the AI cap): the owner types their own line. */
  | { ok: false; error: string; own?: boolean };

const IDEA_ERRORS: Record<Exclude<IdeasRunResult, { ok: true }>["reason"], string> = {
  ai_cap_reached:
    "This month’s AI allowance is used up, so Worker Bee can’t suggest posts. Type your own line above.",
  hourly_limit:
    "That’s a lot of tries this hour. Type your own line, or try again in a little while.",
  not_set_up: "Worker Bee can’t suggest posts right now. Type your own line above.",
  invented:
    "Worker Bee’s ideas mentioned prices or offers you didn’t give, so they were dropped. Try again.",
  failed: "Worker Bee couldn’t come up with ideas just now. Try again, or type your own line.",
};

/** The page's last captions, for the drafts' themes (none when it can't list). Never logged. */
async function recentCaptions(
  db: ServiceClient,
  tenant: { id: string; organizationId: string },
): Promise<string[]> {
  try {
    const account = await firstAccount(db, tenant);
    if (!account || !(LISTED_POST_PLATFORMS as readonly string[]).includes(account.platform)) {
      return [];
    }
    const { posts } = await getSocialProvider().listAccountPosts({
      accountId: account.zernioAccountId,
      limit: 25,
      signal: AbortSignal.timeout(15_000),
    });
    return pageCaptions(posts);
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId: tenant.id, step: "first_post_captions" } });
    return [];
  }
}

/**
 * Need an idea?: Worker Bee's 3 ready-to-post drafts for this business, from its facts, the tag,
 * who they want to reach and the page's recent captions. One AI call, under the AI cap and the
 * first post's hourly limit; the page keeps them (Show 3 more asks once more).
 */
export async function firstPostIdeasAction(input: unknown): Promise<IdeasState> {
  const parsed = ideasSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Try again." };
  const tenant = await tenantFor("posts.write");
  if (!tenant) return { ok: false, error: NOT_ALLOWED };
  const db = getServiceClient();
  const [{ businessName, facts }, { data: t }, captions, maxLength] = await Promise.all([
    loadBusinessFacts(db, tenant.id),
    db.from("tenants").select("read_answers").eq("id", tenant.id).single(),
    recentCaptions(db, tenant),
    textMaxFor(db, tenant),
  ]);
  const answers = parseReadAnswers(t?.read_answers);
  const { tag } = wantTag(answers, { postsFound: null, messagesFound: 0, followers: null });
  const result = await writeIdeaDrafts(
    { db, llm: getLlmClientOrNull() },
    {
      tenantId: tenant.id,
      actor: tenant.userId,
      more: parsed.data.more,
      businessName,
      tag,
      reach: answers.reach?.value ?? null,
      facts,
      captions,
      avoid: parsed.data.avoid,
      maxLength,
    },
  );
  if (result.ok) return { ok: true, drafts: result.drafts };
  return {
    ok: false,
    error: IDEA_ERRORS[result.reason],
    ...(result.reason === "ai_cap_reached" || result.reason === "not_set_up" ? { own: true } : {}),
  };
}

// --- Step 3: Worker Bee writes it -------------------------------------------------------------------

const writeSchema = z.object({
  mode: z.enum(WRITE_MODES),
  idea: z.string().trim().min(1).max(IDEA_MAX),
  current: z.string().max(POST_TEXT_MAX),
  hasPhoto: z.boolean(),
});

export type WriteState =
  | { ok: true; text: string }
  /** `own`: Worker Bee can't write it (the AI cap): the owner writes it themselves. */
  | { ok: false; error: string; own?: boolean };

const WRITE_ERRORS: Record<Exclude<FirstPostRunResult, { ok: true }>["reason"], string> = {
  ai_cap_reached:
    "This month’s AI allowance is used up, so Worker Bee can’t write it. Write it yourself here.",
  hourly_limit: "That’s a lot of tries this hour. Edit this one, or try again in a little while.",
  not_set_up: "Worker Bee can’t write posts right now. Write it yourself here.",
  invented:
    "Worker Bee’s try mentioned a price or offer you didn’t give, so it was dropped. Write again.",
  failed: "Worker Bee couldn’t write it just now. Write again.",
};

/** ↻ Write again, Shorter, or the first write after Write it for me. Counts toward the AI cap. */
export async function writeFirstPostAction(input: unknown): Promise<WriteState> {
  const parsed = writeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Write a line about this week first." };
  const tenant = await tenantFor("posts.write");
  if (!tenant) return { ok: false, error: NOT_ALLOWED };
  const db = getServiceClient();
  const [{ businessName, facts }, { data: t }, maxLength] = await Promise.all([
    loadBusinessFacts(db, tenant.id),
    db.from("tenants").select("read_answers").eq("id", tenant.id).single(),
    textMaxFor(db, tenant),
  ]);
  const { tag } = wantTag(parseReadAnswers(t?.read_answers), {
    postsFound: null,
    messagesFound: 0,
    followers: null,
  });
  const result = await writeFirstPost(
    { db, llm: getLlmClientOrNull() },
    {
      tenantId: tenant.id,
      actor: tenant.userId,
      businessName,
      tag,
      mode: parsed.data.mode,
      idea: parsed.data.idea,
      current: parsed.data.current,
      hasPhoto: parsed.data.hasPhoto,
      facts,
      maxLength,
    },
  );
  if (result.ok) return { ok: true, text: result.text };
  return {
    ok: false,
    error: WRITE_ERRORS[result.reason],
    ...(result.reason === "ai_cap_reached" || result.reason === "not_set_up" ? { own: true } : {}),
  };
}

// --- Post now ------------------------------------------------------------------------------------------

const mediaSchema = z.object({
  url: z.string().max(2000),
  type: z.enum(["image", "video"]),
  seconds: z.number().nonnegative().max(36_000).nullish(),
  width: z.number().int().positive().max(20_000).nullish(),
  height: z.number().int().positive().max(20_000).nullish(),
});

const postSchema = z.object({
  text: z.string().trim().min(1).max(POST_TEXT_MAX),
  media: mediaSchema.nullable(),
  /** TikTok: the owner ticked "I've checked this post and agree to publish it to TikTok". */
  consent: z.boolean().optional(),
});

export type PostNowState =
  | { ok: true; post: LivePost }
  /** `plan`: the free post is used; the plan page is the way on. */
  | { ok: false; error: string; plan?: boolean };

const TRY_AGAIN = "The post couldn’t go out. Try again.";
const ON_ITS_WAY = "A post is on its way already. Wait a moment, then reload the page.";
const NO_ACCOUNT = "Connect an account first, and Waggle helps you write your first post.";

/**
 * Post now: publishes at once to the platform they connected, through the normal posting path.
 * Without a card it's free, every time, to their 1 account (decision 6, 5 Dec): a claim on the
 * business is taken before sending (only while it's as read, so two taps can't both send) and
 * given back when the post doesn't go out. The first one that goes out stays the first post.
 */
export async function postFirstPost(input: unknown): Promise<PostNowState> {
  const parsed = postSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Write the post first." };
  const tenant = await tenantFor("posts.write");
  if (!tenant) return { ok: false, error: NOT_ALLOWED };
  const db = getServiceClient();
  const { text, media, consent } = parsed.data;

  if (media) {
    const mock = resolveSocialProviderMode(process.env) === "mock";
    const opts = { mock, appUrl: process.env.APP_URL };
    const ours =
      media.type === "video"
        ? isUploadedVideoUrl(media.url, opts)
        : isUploadedImageUrl(media.url, opts);
    if (!ours) return { ok: false, error: "Add the photo or video again." };
  }

  const [accounts, noCard, { data: t }] = await Promise.all([
    loadConnected(db, tenant.id),
    orgOnFree(db, tenant.organizationId),
    db.from("tenants").select("first_free_post_at, first_post_id").eq("id", tenant.id).single(),
  ]);
  const destinations = firstPostDestinations(accounts, noCard);
  if (!destinations.length) return { ok: false, error: NO_ACCOUNT };
  const platforms = destinations.map((d) => d.platform);
  const mediaLine = mediaProblem(platforms, media);
  if (mediaLine) return { ok: false, error: mediaLine };
  if (needsConsentFor(platforms) && !consent) return { ok: false, error: CONSENT_NEEDED };
  const before = t?.first_post_id ? await loadLivePost(db, tenant.id, t.first_post_id) : null;
  const claimedAt = t?.first_free_post_at ?? null;
  const decision = freePostDecision({ onFree: noCard });
  const first = becomesFirstPost(before);
  const refuse = async (reason: string) => {
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "first_post_refused",
      actor: tenant.userId,
      details: { reason },
    });
    return { ok: false as const, error: ON_ITS_WAY };
  };

  const now = new Date().toISOString();
  if (decision === "free") {
    // Claimed only while it's as we read it: a second tap (or tab) finds it taken.
    const claim = db.from("tenants").update({ first_free_post_at: now }).eq("id", tenant.id);
    const { data: claimed } = await (
      claimedAt ? claim.eq("first_free_post_at", claimedAt) : claim.is("first_free_post_at", null)
    ).select("id");
    if (!claimed?.length) return refuse("claim_taken");
  }
  const giveBack = async () => {
    if (decision !== "free") return;
    await db
      .from("tenants")
      .update({ first_free_post_at: claimedAt })
      .eq("id", tenant.id)
      .eq("first_free_post_at", now);
  };

  try {
    const result = await createPost(
      { db, social: getSocialProvider },
      {
        tenantId: tenant.id,
        userId: tenant.userId,
        content: text,
        accountIds: destinations.map((d) => d.id),
        scheduledFor: null,
        tiktokConsent: consent === true,
        media: media
          ? [
              {
                url: media.url,
                type: media.type,
                seconds: media.seconds ?? null,
                width: media.width ?? null,
                height: media.height ?? null,
              },
            ]
          : [],
        via: { setup: "first_post" },
      },
    );
    if (!result.ok) {
      await giveBack();
      const platform = platformLabel(destinations[0].platform);
      const error =
        result.error === "not_accepted"
          ? (result.problems[0]?.message ?? TRY_AGAIN)
          : result.error === "account_disconnected"
            ? `Your ${platform} account is disconnected. Reconnect it, then try again.`
            : result.error === "consent_required"
              ? CONSENT_NEEDED
              : TRY_AGAIN;
      return { ok: false, error };
    }
    if (result.outcome === "failed") {
      await giveBack();
      return { ok: false, error: result.error ?? TRY_AGAIN };
    }
    if (first) {
      await db.from("tenants").update({ first_post_id: result.postId }).eq("id", tenant.id);
    }
    // The first post live is the owner's first win: through onboarding (owner, 7 Dec).
    await markOnboardingDone(db, {
      tenantId: tenant.id,
      how: "first_win",
      userId: tenant.userId,
    }).catch(() => false);
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "first_post_published",
      actor: tenant.userId,
      details: {
        postId: result.postId,
        free: decision === "free",
        first,
        platforms: destinations.map((d) => d.platform),
        photo: media?.type === "image",
        video: media?.type === "video",
        outcome: result.outcome,
      },
    });
    const post = await loadLivePost(db, tenant.id, result.postId);
    return post ? { ok: true, post } : { ok: false, error: TRY_AGAIN };
  } catch (err) {
    // Unclear whether it went out: the free post stays claimed (never sent twice, rule 7).
    Sentry.captureException(err, { extra: { tenantId: tenant.id, step: "first_post_send" } });
    return { ok: false, error: "Something went wrong. Reload the page to see if it went out." };
  }
}

/**
 * Step 4 asks now and then: the post's status and its link once the platform has it. `postId`: the
 * post just sent (a Free owner's later post, decision 6); else the business's first post.
 */
export async function firstPostStatus(input?: unknown): Promise<{ post: LivePost | null }> {
  const tenant = await tenantFor("posts.write");
  if (!tenant) return { post: null };
  const db = getServiceClient();
  const asked = z.object({ postId: z.string().uuid() }).safeParse(input);
  if (asked.success) return { post: await loadLivePost(db, tenant.id, asked.data.postId) };
  const { data: t } = await db.from("tenants").select("first_post_id").eq("id", tenant.id).single();
  return { post: t?.first_post_id ? await loadLivePost(db, tenant.id, t.first_post_id) : null };
}
