import type {
  BookLink,
  BookType,
  GoogleListing,
  HoursPeriod,
  ListingAttribute,
  ListingPhoto,
  ListingService,
  PhotoCategory,
  SpecialDay,
} from "./google-listing";
import type {
  BestTimeSlot,
  DashboardSummary,
  Demographics,
  FollowerSeries,
  OnlineFollowers,
  PostTimelinePoint,
  ProviderPostMetrics,
} from "./analytics-types";

import { isPlatformId, PLATFORM_IDS, type PlatformId } from "./platforms";

/** Every platform Zernio offers (src/lib/social/platforms.ts has what each one allows). */
export const SOCIAL_PLATFORMS = PLATFORM_IDS;
export type SocialPlatform = PlatformId;
export const isSocialPlatform = isPlatformId;

/** Zernio's dry run of a post (`POST /v1/tools/validate/post`): per-platform problems. */
export interface PostValidation {
  valid: boolean;
  errors: { platform: string; message: string }[];
  warnings: { platform: string; message: string }[];
}

/**
 * Zernio's check of a media link (`POST /v1/tools/validate/media`): reachable, really an image,
 * video or PDF (from its bytes), its size, and each platform's size limit. Private and localhost
 * links are refused by Zernio (SSRF). A Google Drive share link is checked against the file.
 */
export interface MediaCheck {
  valid: boolean;
  /** When not valid: MEDIA_UNDECODABLE, MEDIA_URL_UNREACHABLE or MEDIA_URL_NOT_ALLOWED. */
  code: string | null;
  error: string | null;
  type: "image" | "video" | "document" | null;
  format: string | null;
  size: number | null;
  /** Per platform: whether the file is within its upload size limit. */
  platformLimits: Record<string, { withinLimit: boolean; limitFormatted: string }>;
}

export interface CreatePostInput {
  content: string;
  /** Public HTTPS URLs (Zernio media presign flow, T14). `media` wins when both are given. */
  mediaUrls?: string[];
  /**
   * The same files with what kind each is (and alt text), so Zernio never has to guess the type
   * from the link: a video it reads as a photo fails on Instagram.
   */
  media?: PostMedia[];
  targets: { platform: SocialPlatform; accountId: string }[];
  /** null publishes now. */
  publishAt: Date | null;
  idempotencyKey: string;
  /**
   * TikTok: the owner ticked "I've checked this post and agree to publish it" (TikTok requires it
   * on every post). Without it a TikTok target is refused.
   */
  tiktokConsent?: boolean;
  /** YouTube's video title (100 max); without it Zernio uses the caption's first line. */
  youtubeTitle?: string;
  /** Pinterest's board (T64); without it Zernio pins to the account's first board. */
  pinterestBoardId?: string;
  /**
   * Per platform (T75): text for that platform only and its `platformSpecificData` (post type,
   * first comment, YouTube/Instagram/Facebook options), already filtered to what it accepts.
   * When given for a platform it replaces `youtubeTitle` / `pinterestBoardId` there.
   */
  extras?: Partial<Record<string, TargetExtras>>;
  /**
   * T75: post in the brand's next free queue slot (`queuedFromProfile`); Zernio picks and holds
   * the time. Wins over `publishAt`.
   */
  queueProfileId?: string;
}

/**
 * Changes a post Zernio holds that hasn't gone out (`PUT /v1/posts/{postId}`, Posts Round 3):
 * only the fields given are sent. `targets` (with `extras`) replaces the platforms list; send it
 * whenever accounts, per-platform text or options, or the files change.
 */
export interface UpdatePostInput {
  postId: string;
  idempotencyKey: string;
  content?: string;
  media?: PostMedia[];
  targets?: CreatePostInput["targets"];
  extras?: CreatePostInput["extras"];
  tiktokConsent?: boolean;
  /** The new time (always ahead: a moved or edited post stays planned). */
  publishAt?: Date;
}

/** A brand's posting times (`/v1/queue/slots`, T75): dayOfWeek 0 = Sunday, time "HH:mm". */
export type PostingQueue = {
  timezone: string;
  slots: { dayOfWeek: number; time: string }[];
  /** The next free times, ISO, soonest first. */
  nextSlots: string[];
};

/** One target's extra createPost fields (T75). */
export type TargetExtras = {
  customContent?: string;
  /** This platform's own files (Zernio `customMedia`), replacing `mediaItems` there only. */
  customMedia?: { type?: MediaKind; url: string; altText?: string }[];
  platformSpecificData?: Record<string, unknown>;
};

/** A video (or other file) is a video when its URL ends like one; Zernio reads the same. */
export const isVideoUrl = (url: string): boolean =>
  /\.(mp4|mov|webm|m4v|mpeg|avi)(\?|$)/i.test(url);

/** Zernio's media item types (`mediaItems[].type`, docs /posts/create-post). */
export type MediaKind = "image" | "video" | "gif" | "document";

/** One file of a post: its public link, what it is when Waggle knows, and its alt text. */
export interface PostMedia {
  url: string;
  type?: MediaKind | null;
  altText?: string | null;
}

/**
 * The kind a link's extension says, the way Zernio infers it (null when the link has no known
 * extension, e.g. a copied file named without one).
 */
export function mediaKindFromUrl(url: string): MediaKind | null {
  let path = url;
  try {
    path = new URL(url).pathname;
  } catch {
    path = url.split(/[?#]/)[0];
  }
  if (isVideoUrl(path)) return "video";
  if (/\.gif$/i.test(path)) return "gif";
  if (/\.pdf$/i.test(path)) return "document";
  if (/\.(jpe?g|png|webp|heic|heif|avif|bmp|tiff?)$/i.test(path)) return "image";
  return null;
}

/** The kind a MIME type says (an upload's content type, Zernio's media check), or null. */
export function mediaKindFromMime(mime: string | null | undefined): MediaKind | null {
  const m = (mime ?? "").toLowerCase().split(";")[0].trim();
  if (m === "image/gif") return "gif";
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  if (m === "application/pdf") return "document";
  return null;
}

/**
 * The type to send for one file. The extension wins when it has one (Zernio refuses a `type`
 * that contradicts it); otherwise what Waggle stored about the file. Null: let Zernio infer.
 */
export function mediaKindOf(m: PostMedia): MediaKind | null {
  return mediaKindFromUrl(m.url) ?? m.type ?? null;
}

/** A post's files, from `media` or else the bare `mediaUrls`. */
export function postMediaOf(input: Pick<CreatePostInput, "media" | "mediaUrls">): PostMedia[] {
  return input.media ?? (input.mediaUrls ?? []).map((url) => ({ url }));
}

/**
 * Zernio's `mediaItems` for a post: `{ type, url }` per file (and `altText` when given), the
 * shape docs.zernio.com/posts/create-post describes.
 */
export function toMediaItems(
  media: PostMedia[],
): { type?: MediaKind; url: string; altText?: string }[] {
  return media.map((m) => {
    const type = mediaKindOf(m);
    const alt = m.altText?.trim();
    return {
      ...(type ? { type } : {}),
      url: m.url,
      ...(alt ? { altText: alt } : {}),
    };
  });
}

/** One platform's outcome on a post (webhooks, retry), kept in `posts.platform_results`. */
export interface PostPlatformResult {
  platform: string;
  /** Zernio's account id; missing on rows saved before 25 Nov. */
  accountId?: string | null;
  status: string;
  /** The post's id on the platform, once published (from the post.published webhook). */
  platformPostId?: string | null;
  url: string | null;
  error: string | null;
  /** Zernio's stable failure category (auth_expired, user_content, …). */
  errorCategory?: string | null;
}

export type ProviderPostStatus =
  | "draft"
  | "pending_approval"
  | "scheduled"
  | "publishing"
  | "published"
  | "partial"
  | "failed"
  | "cancelled";

export interface ProviderMessage {
  /** The platform's own message id (Meta's `mid`), the webhook's `message.platformMessageId`. */
  id: string;
  direction: "incoming" | "outgoing";
  text: string | null;
  createdAt: string;
  /** Who wrote it, when the platform says (first-connect catch-up). */
  senderName?: string | null;
}

/**
 * A DM conversation of one account (`GET /v1/inbox/conversations`, docs.zernio.com
 * /messages/list-inbox-conversations). On Instagram/Facebook it includes the history Zernio
 * replays from Meta at connect (up to 500 conversations, stored as read, no webhooks).
 */
export interface ProviderConversation {
  /** Opaque; the same id inbox webhooks carry as `conversationId`. */
  id: string;
  participantId: string | null;
  participantName: string | null;
  updatedTime: string | null;
}

export interface ProviderCommentReply {
  id: string;
  text: string | null;
  /** Written by the connected account (our own reply). */
  fromOwner: boolean;
  createdAt: string | null;
}

/** Per call: abort after the job's budget (docs/tdd.md §7.2). Defaults to the adapter timeout. */
export interface CallOptions {
  signal?: AbortSignal;
}

/**
 * Connections that sign in on the partner's own page through Zernio's link (18 Nov; every one is
 * on docs.zernio.com/for-you/platforms). Ad networks go through `/v1/connect/{platform}/ads`.
 */
export const INTEGRATION_KINDS = [
  "googleanalytics",
  "slack",
  "wix",
  "hubspot",
  "salesforce",
  "stripe",
  "googleads",
  "tiktokads",
  "redditads",
  "microsoftads",
  "xads",
] as const;
export type IntegrationKind = (typeof INTEGRATION_KINDS)[number];
export const isIntegrationKind = (v: unknown): v is IntegrationKind =>
  typeof v === "string" && (INTEGRATION_KINDS as readonly string[]).includes(v);

/** A top-level comment on a post (inbox backfill, T16). Ids are the platform's, as in webhooks. */
export interface ProviderComment {
  id: string;
  text: string;
  authorName: string | null;
  fromOwner: boolean;
  createdAt: string | null;
  /** One of the replies Zernio carries inline is the account's own (first-connect catch-up). */
  ownerReplied?: boolean;
  /** When the account's first own reply was written, when Zernio says (response score). */
  ownerRepliedAt?: string | null;
}

/**
 * What a connected account says it is (setup item G, 23 Nov): read right after connect so setup
 * can tell the kind of business and make its business profile without waiting for the 30-day read.
 * Facebook: the selected Page's `category` from `GET /v1/accounts/{id}/facebook-page`. Instagram:
 * `profile.biography` and `website` from `GET /v1/accounts/{id}/instagram/business-discovery`.
 * Google Business: `categories` and `profile.description` from
 * `GET /v1/accounts/{id}/gmb-location-details?readMask=categories,profile`. Every other platform,
 * and any failure, gives the empty info (never thrown: setup goes on without it).
 * `name` (24 Nov): the platform's own page or location name, exactly as the business wrote it
 * (Facebook: the selected Page's `name`; Google Business: the location `title`). Null elsewhere.
 */
export interface AccountCategory {
  name: string | null;
  category: string | null;
  bio: string | null;
  website: string | null;
  description: string | null;
}

/** A Facebook Page the owner allowed, for Waggle's one-Page picker (no access token). */
export interface FacebookPage {
  id: string;
  name: string;
  username: string | null;
  category: string | null;
}

/** The Facebook user who signed in, as the headless return carries it (`userProfile`). */
export interface FacebookUserProfile {
  id?: string;
  name?: string;
  profilePicture?: string;
}

export const EMPTY_ACCOUNT_CATEGORY: AccountCategory = {
  name: null,
  category: null,
  bio: null,
  website: null,
  description: null,
};

/**
 * A connected account's public profile on any platform (Know the business faster on every
 * platform, 11 Dec): what the Google search at first connect and the website reader start from.
 * Zernio's docs (checked 11 Dec) give, beyond the Facebook, Instagram and Google Business reads:
 * - every platform: `displayName` from `GET /v1/accounts/{accountId}` (docs.zernio.com/accounts/get-account);
 * - LinkedIn: `metadata.profileData.bio`, the organization's description (or a member's headline);
 * - WhatsApp: `metadata.verifiedName` and `metadata.displayPhoneNumber`;
 * - Google Business: `phoneNumbers.primaryPhone` and `websiteUri` from
 *   `GET /v1/accounts/{accountId}/gmb-location-details?readMask=phoneNumbers,websiteUri`.
 * No platform's docs give a structured city or address we can read after connect; TikTok,
 * YouTube, Threads, X, Pinterest, Bluesky and Reddit give no bio or website at all.
 * Any field may be null; failures give the empty profile (never thrown).
 */
export interface AccountProfile {
  /** The platform's display name (page, organization, channel or account name). */
  name: string | null;
  /** Free text (LinkedIn's description or headline): cityFromText / phoneFromText read it. */
  bio: string | null;
  /** A structured phone (WhatsApp's number, Google Business's primary phone). */
  phone: string | null;
  website: string | null;
}

export const EMPTY_ACCOUNT_PROFILE: AccountProfile = {
  name: null,
  bio: null,
  phone: null,
  website: null,
};

/**
 * A connected account's public business info (found facts, decision 7, 20 Nov). Facebook:
 * `GET /v1/accounts/{accountId}/facebook-page-info` (docs.zernio.com/account-settings/get-facebook-page-info).
 * Instagram: `GET /v1/accounts/{accountId}/instagram/business-discovery?username=` on the
 * account's own handle (docs.zernio.com/instagram/get-instagram-business-discovery), which only
 * works for an account connected through Facebook Login. Neither gives an address or a category.
 */
export interface BusinessProfile {
  source: "facebook_page" | "instagram_profile";
  /** Instagram's display name; null on Facebook (the Page info has none). */
  name: string | null;
  /** Instagram biography, or the Page's About (short) and Additional information (long). */
  about: string | null;
  website: string | null;
  /** Facebook only. */
  phone: string | null;
  /** Facebook only. */
  emails: string[];
  /** Facebook only: `{day}_{slot}_{open|close}` → "HH:MM", e.g. mon_1_open: "09:00". */
  hours: Record<string, string>;
  /** Instagram only: the newest posts' captions, newest first. */
  captions: string[];
}

/** A review (recommendation) on a connected Facebook Page (T42). Ids are Zernio's. */
export interface ProviderReview {
  id: string;
  reviewerName: string | null;
  /** Facebook: true = recommends, false = doesn't recommend, null = not given. */
  recommends: boolean | null;
  /** Google: 1–5 stars; null elsewhere. */
  rating?: number | null;
  text: string;
  createdAt: string;
  hasReply: boolean;
  /** Link to the review on Facebook, when Zernio gives one. */
  reviewUrl: string | null;
}

/** Zernio's spend this billing cycle, split by profile (= tenant). T17. */
export interface ProviderUsage {
  periodStart: string | null;
  periodEnd: string | null;
  totalUsd: number;
  /** Credits, 10DLC, Verify: not tied to a profile. */
  unattributedUsd: number;
  byProfile: { profileId: string; totalUsd: number }[];
}

/** A connected account's picture on its platform (T57). The link may expire: copy it. */
export interface AccountPicture {
  accountId: string;
  pictureUrl: string | null;
}

export interface AccountHealth {
  accountId: string;
  platform: string;
  username: string | null;
  status: "healthy" | "warning" | "error";
  needsReconnect: boolean;
  canPost: boolean;
  issues: string[];
}

/**
 * `GET /v1/accounts/health?profileId=` (25 Nov). `complete` is true only when the answer clearly
 * covers the whole profile: the summary's total matches the accounts listed and every account
 * listed belongs to the profile. Only then may a missing account be treated as gone.
 */
export interface AccountsHealthReport {
  accounts: AccountHealth[];
  complete: boolean;
}

export type TelegramConnectStatus =
  | { status: "pending" }
  | { status: "expired" }
  | { status: "connected"; accountId: string | null; username: string | null };

import type { WhatsAppTemplate } from "./whatsapp-templates";

// Zernio sits behind this interface (CLAUDE.md rule 1). Ids are Zernio ids.
export type PhoneNumberType = "local" | "mobile" | "national" | "toll_free";

/** A country's phone number offer (T82a, `GET /v1/phone-numbers/countries`). */
export interface PhoneCountry {
  code: string;
  types: {
    numberType: PhoneNumberType;
    monthlyCents: number;
    needsKyc: boolean;
    callsAvailable: boolean;
    smsAvailable: boolean;
    inStock: boolean;
    /** "request": the number is ordered, not handed over at once. */
    instant: boolean;
  }[];
}

/** A number the brand owns (`GET /v1/phone-numbers?profileId`). */
export interface OwnedNumber {
  id: string;
  phoneNumber: string;
  country: string;
  numberType: string | null;
  status: string;
  monthlyCents: number | null;
}

/** Texting on a number (T82c, `POST /v1/phone-numbers/{id}/sms`). */
export interface SmsOnNumber {
  enabled: boolean;
  /** The account texts are sent from and arrive on; null when texting couldn't be turned on. */
  accountId: string | null;
  /** The number can't text at all. */
  notCapable: boolean;
  /** Still being set up at the carrier: try again shortly. */
  notReady: boolean;
  /** US: carriers must approve the business before it can send. */
  needsRegistration: boolean;
}

export type SmsRegistrationStatus =
  "requested" | "changes_requested" | "pending" | "approved" | "rejected" | "deactivated";

/** A US texting registration covering a number (T82c, `/v1/sms/registrations`). */
export interface SmsRegistration {
  id: string;
  type: "standard_10dlc" | "sole_prop_10dlc" | "toll_free";
  status: SmsRegistrationStatus;
  declineReason: string | null;
  /** Sole proprietors: waiting for the code texted to the owner's mobile. */
  awaitingOtp: boolean;
  phoneNumbers: string[];
}

export const RCS_AGENT_STATUSES = [
  "requested",
  "changes_requested",
  "brand_vetting",
  "agent_review",
  "testing",
  "launch_review",
  "launching",
  "live",
  "rejected",
  "deactivated",
] as const;
export type RcsAgentStatus = (typeof RCS_AGENT_STATUSES)[number];

/** A brand's RCS agent (T83, `/v1/rcs/agents`): the verified sender carriers approve. */
export interface RcsAgentView {
  id: string;
  status: RcsAgentStatus;
  /** Launch market (ISO 2-letter); US agents add a testing step. */
  country: string | null;
  displayName: string;
  useCase: string | null;
  /** The inbox account, once the agent exists with the carriers. */
  accountId: string | null;
  /** The review note while changes are asked for. */
  reviewNote: string | null;
  declineReason: string | null;
  /** The launch details were sent. */
  launchSent: boolean;
  testDevices: {
    id: string;
    phoneNumber: string;
    inviteStatus: "PENDING" | "ACCEPTED" | "DECLINED";
  }[];
  /** What was filed, to prefill the fix-and-resend form. */
  filed: { brand: Record<string, unknown> | null; profile: Record<string, unknown> | null };
}

export const IMESSAGE_SENDER_STATUSES = [
  "ordering",
  "awaiting_payment",
  "activating",
  "active",
  "suspended",
  "canceled",
  "failed",
] as const;
export type ImessageSenderStatus = (typeof IMESSAGE_SENDER_STATUSES)[number];

/** A brand's iMessage number (T83c, `/v1/imessage/senders/order`). */
export interface ImessageSenderView {
  id: string;
  status: ImessageSenderStatus;
  region: "US" | "GB" | null;
  /** The number, once activation assigns it. */
  handle: string | null;
  /** `imessage://` link that opens Messages on the number with a prefilled text. */
  optInLink: string | null;
  priceCents: number | null;
  displayName: string | null;
  failureReason: string | null;
  /** The inbox account, created at activation. */
  accountId: string | null;
}

/** A number that turns on the moment it's ordered. */
export interface ImessageNumber {
  id: string;
  phone: string;
  location: string | null;
}

export type ImessageOrderResult =
  | { kind: "ordered"; id: string; status: ImessageSenderStatus }
  /** The team has no card or isn't on usage billing (402/422): staff must fix it. */
  | { kind: "billing" }
  /** The provider refused the order; nothing was charged (502). */
  | { kind: "refused" };

/** A blog on a connected site (T84a, `/v1/accounts/{id}/blogs`). */
export interface BlogView {
  id: string;
  title: string;
  /** Slug, or the site's host name on WordPress. */
  handle: string | null;
}

/** An article on a connected blog (T84a). */
export interface BlogArticleView {
  id: string;
  title: string;
  /** Public address while it's published (WordPress); null otherwise. */
  url: string | null;
  isPublished: boolean;
  /** WordPress: `future` is scheduled. */
  status: string | null;
  /** When it went out, or when it's scheduled to. */
  date: string | null;
}

export interface Money {
  /** Decimal string in the store currency, e.g. "24.00". */
  amount: string;
  currency: string;
}

/** A connected Shopify or WooCommerce store (T84b, `GET /v1/commerce/store`). */
export interface StoreView {
  accountId: string;
  platform: "shopify" | "woocommerce";
  name: string;
  domain: string;
  url: string | null;
  currency: string;
  capabilities: string[];
}

export interface ProductView {
  id: string;
  title: string;
  status: string;
  imageUrl: string | null;
  url: string | null;
  variants: {
    id: string;
    title: string;
    price: Money | null;
    /** Units on hand; null when the store doesn't track it. */
    stock: number | null;
  }[];
}

/** An order, with only what the shop list shows (customer details stay on the platform). */
export interface OrderView {
  id: string;
  number: string;
  status: string | null;
  paymentStatus: string | null;
  total: Money | null;
  createdAt: string | null;
  /** "Ube cheesecake ×2, Office coffee box" */
  items: string;
  customerName: string | null;
}

/** A OneDrive item (T84c, `GET /v1/files`). */
export interface DriveItem {
  id: string;
  name: string;
  kind: "file" | "folder";
  mimeType: string | null;
  size: number | null;
}

/** A number's call settings (T82b, `POST /v1/phone-numbers/{id}/voice`). */
export interface VoiceSettings {
  enabled: boolean;
  /** "tel:+E164" (or a SIP address); null when calls go straight to voicemail. */
  forwardTo: string | null;
  voicemailGreeting: string | null;
  businessHoursEnabled: boolean;
  businessHoursTimezone: string | null;
  businessHours: { day: number; open: string; close: string }[];
}

export type PurchaseResult =
  | { kind: "bought"; id: string; phoneNumber: string; profileId: string | null }
  /** The country needs an ID check, or the team needs a card: Waggle never shows the link. */
  | { kind: "needs_id" }
  | { kind: "needs_payment" };

/** A calendar event (T81d, `GET /v1/calendar/events`): times keep the calendar's own offset. */
export interface CalendarEventSummary {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  /** False for events marked free; cancelled ones are left out. */
  busy: boolean;
}

/** Where an email address connects (T80b, `POST /v1/email/imap/discover`). */
export interface EmailDiscovery {
  route: "imap" | "google_oauth" | "microsoft_oauth" | "unsupported";
  providerName: string | null;
  /** App password label, e.g. "App-specific password"; null when none is named. */
  passwordLabel: string | null;
  helpUrl: string | null;
  steps: string[];
  /** Settings to switch on at the provider first. */
  preflight: { text: string; url: string | null }[];
}

/** A site, shop or tool connected on the profile (T80: shopify, wordpress, webflow, ...). */
export interface Integration {
  id: string;
  platform: string;
  name: string;
  active: boolean;
}

/** What the owner pastes to connect a site with their own keys (T80, nothing installed). */
export type SiteKeys =
  | { kind: "shopify"; shop: string; accessToken: string }
  | { kind: "wordpress"; siteUrl: string; username: string; applicationPassword: string }
  | { kind: "webflow"; siteToken: string };

/** An ads connection on the profile (T79, `metaads`, `googleads`, ...). */
export interface AdConnection {
  id: string;
  platform: string;
  name: string;
  /** The posting account it was connected from (classic Meta connect). */
  parentAccountId: string | null;
  active: boolean;
}

/** An ad account an ads connection reaches (`GET /v1/ads/accounts`). */
export interface AdAccount {
  id: string;
  name: string;
  currency: string;
  minDailyBudget: number | null;
  /** Whether the ad account has a payment method (Meta). */
  billing: "ok" | "missing" | "unknown";
  usable: boolean;
}

export type AdCampaignStatus =
  "active" | "paused" | "pending_review" | "rejected" | "completed" | "cancelled" | "error";

/** A campaign as listed (`GET /v1/ads/campaigns`). Money in whole currency units. */
export interface AdCampaignSummary {
  id: string;
  platform: string;
  name: string;
  status: AdCampaignStatus;
  budget: { amount: number; type: "daily" | "lifetime" } | null;
  currency: string | null;
  spend: number;
  reach: number;
  clicks: number;
}

/** An automated ad rule (`/v1/ads/rules`); its name says what it does. */
export interface AdRuleSummary {
  id: string;
  name: string;
  adAccountId: string;
  enabled: boolean;
}

/** A lead form in an ad (T78c, `/v1/ads/lead-forms`). */
export interface LeadForm {
  id: string;
  name: string;
  status: string;
}

export type AdLeadStatus =
  "new" | "contacted" | "unreachable" | "qualified" | "converted" | "disqualified";

/** A lead from an ad's form (T78c, `/v1/ads/leads`). */
export interface AdLead {
  id: string;
  formName: string;
  createdAt: string | null;
  /** Question key → answer. */
  fields: Record<string, string>;
  consents: { checkboxKey: string; isChecked: boolean }[];
  status: AdLeadStatus;
  /** Set when Zernio already linked a contact. */
  contactId: string | null;
}

/** A broadcast as listed (T78b, `/v1/broadcasts`). */
export interface Broadcast {
  id: string;
  name: string;
  platform: string;
  status: "draft" | "scheduled" | "sending" | "completed" | "failed" | "cancelled";
  preview: string;
  scheduledAt: string | null;
  completedAt: string | null;
  recipients: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
}

/** A contact (T78a, `/v1/contacts`). */
export interface Contact {
  id: string;
  name: string;
  email: string | null;
  tags: string[];
  /** Agreed to get messages. */
  subscribed: boolean;
  /** Where they can be messaged, e.g. whatsapp and "+639175550142". */
  platform: string | null;
  identifier: string | null;
  lastMessageAt: string | null;
}

/** A Zernio workflow graph (T77b, `/v1/workflows`): nodes, edges and the trigger node. */
export interface WorkflowGraph {
  nodes: { id: string; type: string; config?: Record<string, unknown>; label?: string }[];
  edges: { id: string; source: string; target: string; sourceHandle?: string }[];
  entryNodeId: string;
}

/** One sequence step as Zernio takes it (T77c): a wait, then a message or a WhatsApp template. */
export type SequenceStep = {
  order: number;
  delayMinutes: number;
  message?: { text: string };
  template?: {
    name: string;
    language: string;
    variableMapping?: Record<string, { field: "name" | "phone" | "email" | "company" | "custom" }>;
  };
};

/** A sequence as listed (T77c). */
export interface Sequence {
  id: string;
  name: string;
  platform: string;
  /** Zernio account id it sends from. */
  accountId: string;
  status: "draft" | "active" | "paused";
  steps: number;
  preview: string;
  enrolled: number;
  completed: number;
  exited: number;
}

/** A chat flow as listed (T77b). */
export interface ChatFlow {
  id: string;
  name: string;
  /** Free text; a link flow (T77d) keeps its ig.me / m.me link here. */
  description: string;
  platform: string;
  status: "draft" | "active" | "paused";
  started: number;
  completed: number;
}

/**
 * What fires a comment automation (Zernio `trigger`). `story_mention` (Instagram only) answers
 * people who mention the account in their story: no keywords, no post (docs.zernio.com
 * /comment-automations/create-comment-automation). Automations round 2 (9 Dec).
 */
export type CommentTrigger = "comment" | "live_comment" | "story_reply" | "story_mention";

/** A comment-to-DM automation (T77a, `/v1/comment-automations`). */
export interface CommentAutomation {
  id: string;
  name: string;
  platform: string;
  /** What fires it; rows Zernio sent without one are comments. */
  trigger: CommentTrigger;
  /** The one post it answers on (`platformPostId`), or null for every post (account-wide). */
  platformPostId: string | null;
  /** Zernio account id. */
  accountId: string;
  keywords: string[];
  matchMode: "exact" | "contains" | "word";
  dmMessage: string | null;
  button: { title: string; url: string } | null;
  commentReply: string | null;
  /**
   * A picture sent right after the DM text as a second message (Zernio `dmMedia`; Teach redesign
   * part 3, decision 6b: the menu photo). Meta may refuse it until the commenter replies; the DM
   * still counts as sent (docs.zernio.com /comment-automations/create-comment-automation).
   */
  dmMedia: CommentDmMedia | null;
  /** Only once per person (else every comment). */
  once: boolean;
  /** A specific post's title, or null for any post. */
  postTitle: string | null;
  isActive: boolean;
  stats: { triggered: number; dmsSent: number; dmsFailed: number; linkClicks: number };
}

export interface CommentAutomationInput {
  name: string;
  accountId: string;
  /** Create only (Automations round 2): what fires it; left out, a comment. */
  trigger?: CommentTrigger;
  /** Create only: the one post it answers on (its platform media id); left out, every post. */
  platformPostId?: string;
  /** Create only: a snippet of that post, shown by Zernio as the post's title. */
  postTitle?: string;
  keywords: string[];
  matchMode: "exact" | "contains" | "word";
  dmMessage?: string;
  button?: { title: string; url: string };
  commentReply?: string;
  /** Left out: kept as it is (an update); null: taken off (an update only). */
  dmMedia?: CommentDmMedia | null;
  once: boolean;
}

/** Zernio's `CommentAutomationDmMedia`: a public URL Meta downloads the file from. */
export interface CommentDmMedia {
  type: "image";
  url: string;
}

/**
 * A dry run's answer (`POST /v1/automations/{automationId}/test`, docs "Test an automation on a
 * sample event"): what the automation would do with one sample, decided by the code its live runs
 * use. Nothing is claimed, sent or written. A paused or draft automation is tested as if it were
 * live and answers `wouldRun: false` with its status ("paused", "draft") as `reason`.
 */
export interface AutomationTestDecision {
  wouldRun: boolean;
  /** keyword_miss, keyword_excluded, other_post, trigger_miss, paused, draft… ; null when it runs. */
  reason: string | null;
  /** What the sample met (a keyword, the trigger, a post), as Zernio words it. */
  matched: string[];
  /** How many steps it would take. */
  steps: number;
}

/** One comment an automation answered, skipped or failed on (the owner sees it; never logged). */
export interface CommentAutomationLogEntry {
  id: string;
  who: string;
  status: "pending" | "sent" | "failed" | "skipped" | "gated";
  at: string | null;
  /** Which door fired it (comment, story_mention, dm…); null on Zernio's older rows. */
  source: string | null;
}

/** Which of Zernio's activity logs to read (`GET /v1/logs` `type`). */
export type ProviderLogType = "api_request" | "connections" | "all";

/**
 * One entry of Zernio's activity log (`GET /v1/logs`), cut to what staff need to trace a connect:
 * codes, ids and Zernio's or the platform's own error text. Never request or response bodies.
 */
export interface ProviderLog {
  type: string;
  status: string | null;
  statusCode: number | null;
  /** `account.connected`, `post.published`, ... */
  action: string | null;
  /** From the entry's metadata when present (e.g. `connect_success`, `connect_failed`). */
  eventType: string | null;
  errorMessage: string | null;
  errorCode: string | null;
  platform: string | null;
  accountId: string | null;
  successUsername: string | null;
  successAccountType: string | null;
  requestId: string | null;
  method: string | null;
  path: string | null;
  operationId: string | null;
  createdAt: string;
}

/**
 * A post on the account itself (docs.zernio.com/accounts/get-account-posts). The docs mark every
 * field optional ("absent fields are omitted"), so all but the id may be null here.
 */
export interface AccountPost {
  id: string;
  message: string | null;
  createdTime: string | null;
  permalink: string | null;
  /** Thumbnail or media URL (links from the platform expire). */
  picture: string | null;
  mediaType: string | null;
  commentCount: number | null;
  likeCount: number | null;
}

export interface SocialProvider {
  /** A 409 for the same externalId returns the existing profile with `alreadyExisted: true`. */
  createProfile(input: {
    name: string;
    externalId: string;
    idempotencyKey?: string;
  }): Promise<{ profileId: string; alreadyExisted: boolean }>;
  /**
   * `headless` (Facebook only, "One Facebook Page per business", approved 8 Dec): no Zernio
   * screens. After Facebook sign-in the browser comes back to `redirectUrl` with
   * `step=select_page` and the sign-in data, and Waggle shows its own one-Page picker
   * (listFacebookPages, selectFacebookPage). Zernio refuses its welcome screen with headless, so
   * none of the welcome branding is sent then.
   */
  getConnectUrl(input: {
    platform: SocialPlatform;
    profileId: string;
    redirectUrl: string;
    headless?: boolean;
  }): Promise<{ authUrl: string }>;
  /**
   * The Pages the owner allowed on Facebook's screen (`GET /v1/connect/facebook/select-page`,
   * headless). The user token goes in `X-Temp-Token`, never the query. Page access tokens are
   * dropped here: never kept or logged.
   */
  listFacebookPages(
    input: { profileId: string; tempToken: string; connectToken: string } & CallOptions,
  ): Promise<{ pages: FacebookPage[]; truncated: boolean }>;
  /**
   * Connects exactly one Page (`POST /v1/connect/facebook/select-page` with `pageId`, never
   * `pageIds`). account.connected follows by webhook as after any connect.
   */
  selectFacebookPage(
    input: {
      profileId: string;
      pageId: string;
      tempToken: string;
      connectToken: string;
      userProfile: FacebookUserProfile;
    } & CallOptions,
  ): Promise<{ accountId: string; username: string | null; displayName: string | null }>;
  /**
   * A profile's Facebook accounts with the Page each one is (`GET /v1/accounts?platform=facebook`:
   * `platformUserId` is the Page id). For greying a Page already on another business.
   */
  listFacebookAccounts(
    input: { profileId: string } & CallOptions,
  ): Promise<{ accountId: string; pageId: string | null; name: string | null }[]>;
  /**
   * Bluesky (T60): connects with the handle and an app password typed in Waggle
   * (`POST /v1/connect/bluesky/credentials`; state `{userId}-{profileId}`, userId is
   * `currentUserId` from `GET /v1/users`). Returns the account when Zernio includes it in the
   * response; account.connected follows by webhook either way. The password is never stored.
   */
  connectBluesky(
    input: { profileId: string; identifier: string; appPassword: string } & CallOptions,
  ): Promise<{ account: { accountId: string; username: string | null } | null }>;
  /**
   * Telegram (T60): an access code for Zernio's bot (`GET /v1/connect/telegram`), valid 15
   * minutes. The owner makes the bot an admin of their channel or group and sends it the code.
   */
  startTelegramConnect(
    input: { profileId: string } & CallOptions,
  ): Promise<{ code: string; expiresAt: string; botUsername: string }>;
  /** Whether the code has been sent yet (`PATCH /v1/connect/telegram?code=`). */
  checkTelegramConnect(input: { code: string } & CallOptions): Promise<TelegramConnectStatus>;
  createPost(
    input: CreatePostInput,
  ): Promise<{ providerPostId: string; status: ProviderPostStatus; scheduledFor?: string | null }>;
  /**
   * Gmail or Outlook sign-in (T81c), asking for the mailbox and calendar areas. No welcome
   * screen: from the API the owner sees only Google's or Microsoft's own pages.
   */
  getMailConnectUrl(
    input: {
      platform: "google" | "microsoft";
      profileId: string;
      redirectUrl: string;
      scopes: readonly ("email" | "calendar" | "files")[];
    } & CallOptions,
  ): Promise<{ authUrl: string }>;
  /**
   * The sign-in link for a connection that opens the partner's own page (design "Every Zernio
   * platform", approved 18 Nov): Google Analytics, Slack, Wix, HubSpot, Salesforce, Stripe and the
   * ad networks. Zernio skips the welcome page on these, so Waggle shows its "Before you connect"
   * note first. `alreadyConnected` when an ads connection already exists on the profile.
   */
  getIntegrationConnectUrl(
    input: {
      kind: IntegrationKind;
      profileId: string;
      redirectUrl: string;
      /** X Ads only: the brand's X posting account (Zernio requires it). */
      postingAccountId?: string;
    } & CallOptions,
  ): Promise<{ authUrl: string } | { alreadyConnected: true }>;
  /** The IPs a WeChat Service Account must whitelist before connecting (18 Nov). */
  getWechatIpWhitelist(input?: CallOptions): Promise<string[]>;
  /**
   * Connects a verified WeChat Service Account with its AppID and AppSecret (18 Nov,
   * docs.zernio.com/platforms/wechat/connect). Returns the values the owner pastes into WeChat's
   * Server Configuration; messages arrive only once that's enabled.
   */
  connectWechat(
    input: { profileId: string; appId: string; appSecret: string } & CallOptions,
  ): Promise<{
    accountId: string;
    name: string;
    server: { url: string; token: string; encodingAESKey: string };
  }>;
  /**
   * What Zernio billed for one profile's pay-per-use over a window (usage at cost, approved
   * 18 Nov): USD per product family from Zernio's usage report (`GET /v1/usage`, metering mode,
   * `range=custom`, projected onto the profile). `from`/`to` are inclusive UTC dates (YYYY-MM-DD).
   */
  getUsageCost(
    input: { profileId: string; from: string; to: string } & CallOptions,
  ): Promise<Record<string, number>>;
  /**
   * Read only (staff connect trace, 26 Nov): one profile's entries in Zernio's activity log
   * (`GET /v1/logs`, kept 90 days) between two instants, newest first, at most `limit` (max 100).
   */
  listLogs(
    input: {
      type: ProviderLogType;
      profileId: string;
      platform?: string;
      from: string;
      to: string;
      limit?: number;
    } & CallOptions,
  ): Promise<ProviderLog[]>;
  /** Turns texting on for a number (T82c); receiving works at once, US sending after approval. */
  enableSms(input: { numberId: string } & CallOptions): Promise<SmsOnNumber>;
  /**
   * The registrations that cover this number. Zernio lists the whole team's, so this keeps only
   * the ones naming `phoneNumber` (never another brand's).
   */
  listSmsRegistrations(input: { phoneNumber: string } & CallOptions): Promise<SmsRegistration[]>;
  /** Files a US registration (10DLC); not idempotent upstream, one attempt. */
  startSmsRegistration(
    input: { body: Record<string, unknown> } & CallOptions,
  ): Promise<{ id: string; status: SmsRegistrationStatus; awaitingOtp: boolean }>;
  verifySmsRegistrationCode(input: { id: string; code: string } & CallOptions): Promise<void>;
  resendSmsRegistrationCode(input: { id: string } & CallOptions): Promise<void>;
  /**
   * The brand's RCS agents (T83a), closed ones included. Zernio lists the whole team's, so this
   * keeps only the ones on `profileId`.
   */
  listRcsAgents(input: { profileId: string } & CallOptions): Promise<RcsAgentView[]>;
  /** Requests an agent with a new company (never a reused one: brands are team-wide). */
  requestRcsAgent(
    input: { body: Record<string, unknown>; idempotencyKey: string } & CallOptions,
  ): Promise<{ id: string; status: RcsAgentStatus }>;
  /** Fixes a request after changes were asked for; it goes back to review. */
  updateRcsAgent(
    input: { agentId: string; body: Record<string, unknown> } & CallOptions,
  ): Promise<void>;
  /** Uploads a logo or banner; Zernio crops it to the carriers' size and returns its URL. */
  uploadRcsAsset(
    input: { file: Blob; kind: "logo" | "banner" } & CallOptions,
  ): Promise<{ url: string }>;
  /** US testing (T83b): invites a phone to receive the agent's messages. */
  addRcsTestDevice(input: { agentId: string; phoneNumber: string } & CallOptions): Promise<void>;
  removeRcsTestDevice(
    input: { agentId: string; testDeviceId: string } & CallOptions,
  ): Promise<void>;
  /**
   * The brand's iMessage numbers (T83c), canceled ones left out. Zernio lists the whole team's,
   * so this keeps only the ones on `profileId`.
   */
  listImessageSenders(input: { profileId: string } & CallOptions): Promise<ImessageSenderView[]>;
  /** Numbers that activate the moment they're ordered (the pool can be empty). */
  listImessageNumbers(input: { region: "US" | "GB" } & CallOptions): Promise<ImessageNumber[]>;
  /**
   * Orders a dedicated number ($200 a month). `purchaseIntentId` makes a repeat return the same
   * order instead of buying twice; the provider order is never retried upstream.
   */
  orderImessageSender(
    input: {
      profileId: string;
      region: "US" | "GB";
      availableNumberId?: string;
      zipCode?: string;
      displayName: string;
      contact: { firstName: string; lastName?: string };
      purchaseIntentId: string;
    } & CallOptions,
  ): Promise<ImessageOrderResult>;
  /** The name on the number's contact card (what people see when they save it). */
  updateImessageSender(
    input: {
      senderId: string;
      displayName: string;
      contact: { firstName: string; lastName?: string };
    } & CallOptions,
  ): Promise<void>;
  /** Cancels the number at once; the started month isn't refunded. */
  cancelImessageSender(input: { senderId: string } & CallOptions): Promise<void>;
  /**
   * A connected site as a store (T84b): currency and what it allows. Null when the site isn't a
   * store (a WordPress site without WooCommerce, 400 platform_not_supported).
   */
  getStore(input: { accountId: string } & CallOptions): Promise<StoreView | null>;
  listProducts(
    input: { accountId: string; cursor?: string } & CallOptions,
  ): Promise<{ products: ProductView[]; nextCursor: string | null }>;
  /** The store's stock locations (where units are counted). */
  listStockLocations(
    input: { accountId: string } & CallOptions,
  ): Promise<{ id: string; name: string }[]>;
  /** Sets a variant's units at one location (`mode: set`, safe to repeat). */
  setStock(
    input: {
      accountId: string;
      productId: string;
      variantId: string;
      locationId: string;
      quantity: number;
    } & CallOptions,
  ): Promise<void>;
  /** The latest orders, newest first. */
  listOrders(
    input: { accountId: string; cursor?: string } & CallOptions,
  ): Promise<{ orders: OrderView[]; nextCursor: string | null }>;
  /**
   * A folder of a Microsoft account's OneDrive, or a search by name (T84c). Needs the `files`
   * area; without it Zernio answers 412 `account_scope_missing`.
   */
  listFiles(
    input: { accountId: string; folderId?: string; q?: string } & CallOptions,
  ): Promise<DriveItem[]>;
  /**
   * Copies a OneDrive file into post media storage and returns its public URL, so a post uses it
   * like an upload. Refuses files over `maxBytes` (413) without storing anything.
   */
  copyFileToMedia(
    input: { accountId: string; fileId: string; maxBytes: number } & CallOptions,
  ): Promise<{ publicUrl: string; contentType: string; name: string; size: number }>;
  /** The blogs on a connected Shopify, WordPress or Webflow site (T84a). */
  listBlogs(input: { accountId: string } & CallOptions): Promise<BlogView[]>;
  /** A blog's latest articles, newest first as the platform returns them. */
  listBlogArticles(
    input: { accountId: string; blogId: string; cursor?: string } & CallOptions,
  ): Promise<{ articles: BlogArticleView[]; nextCursor: string | null }>;
  /**
   * Creates an article: a draft, published now, or scheduled natively on the platform.
   * `Idempotency-Key` makes a retry replay the first create instead of posting twice.
   */
  createBlogArticle(
    input: {
      accountId: string;
      blogId: string;
      body: Record<string, unknown>;
      idempotencyKey: string;
    } & CallOptions,
  ): Promise<BlogArticleView>;
  /** The launch details carriers review (T83b). */
  requestRcsLaunch(
    input: { agentId: string; body: Record<string, unknown> } & CallOptions,
  ): Promise<void>;
  /**
   * Turns calls on for a number and changes the fields given (partial update, safe to repeat).
   * With no fields it changes nothing and returns the current settings: there's no read route.
   * Recording stays off (held: the consent notice's wording is the partner's, not ours).
   */
  setVoice(
    input: {
      numberId: string;
      settings: Partial<{
        forwardTo: string;
        voicemailGreeting: string;
        businessHoursEnabled: boolean;
        businessHoursTimezone: string;
        businessHours: { day: number; open: string; close: string }[];
      }>;
    } & CallOptions,
  ): Promise<VoiceSettings>;
  /** A short-lived link to a call's recording, e.g. a voicemail (T82b; about 10 minutes). */
  getCallRecordingUrl(input: { callId: string } & CallOptions): Promise<string | null>;
  /** Countries and number types Zernio sells, with monthly prices (T82a). */
  listPhoneCountries(input?: CallOptions): Promise<PhoneCountry[]>;
  /** Numbers for sale; padded "best effort" results are left out. */
  searchPhoneNumbers(
    input: { country: string; numberType: PhoneNumberType; areaCode?: string } & CallOptions,
  ): Promise<{ phoneNumber: string; locality: string | null; features: string[] }[]>;
  /**
   * Buys a number for calls (and texts where offered), never WhatsApp. `purchaseIntentId` makes
   * a retry return the same number.
   */
  purchasePhoneNumber(
    input: {
      profileId: string;
      country: string;
      numberType: PhoneNumberType;
      phoneNumber: string;
      wantsSms: boolean;
      purchaseIntentId: string;
    } & CallOptions,
  ): Promise<PurchaseResult>;
  /** The profile's numbers, released ones left out. */
  listOwnedNumbers(input: { profileId: string } & CallOptions): Promise<OwnedNumber[]>;
  /** Gives the number back. Can't be undone. */
  releasePhoneNumber(input: { id: string } & CallOptions): Promise<void>;
  /** The primary calendar's events between `from` and `to` (T81d), cancelled ones left out. */
  listCalendarEvents(
    input: { accountId: string; from: string; to: string } & CallOptions,
  ): Promise<CalendarEventSummary[]>;
  /** Adds an event to the primary calendar (T81d); not idempotent upstream, one attempt. */
  createCalendarEvent(
    input: {
      accountId: string;
      title: string;
      start: string;
      end: string;
      description?: string;
    } & CallOptions,
  ): Promise<{ id: string }>;
  /** Every account on the profile whose platform is in `platforms` (T80). */
  listIntegrations(
    input: { profileId: string; platforms: readonly string[] } & CallOptions,
  ): Promise<Integration[]>;
  /** Connects a site with the owner's own keys (T80); Zernio checks them before saving. */
  connectSiteWithKeys(
    input: { profileId: string; keys: SiteKeys } & CallOptions,
  ): Promise<{ accountId: string; name: string }>;
  /** Finds an email address's provider and settings (T80b); 20 a minute upstream. */
  discoverEmail(input: { email: string } & CallOptions): Promise<EmailDiscovery>;
  /**
   * Connects a mailbox with its (app) password (T80b). Zernio signs in to IMAP and SMTP before
   * storing anything; a failed check is a 422 with the provider's fix in `details.info`.
   */
  connectEmail(
    input: { profileId: string; email: string; password: string; name?: string } & CallOptions,
  ): Promise<void>;
  /** Connects a LINE Official Account with its channel keys (T80b). */
  connectLine(
    input: { profileId: string; channelId: string; channelSecret: string } & CallOptions,
  ): Promise<{ accountId: string; name: string; webhookReady: boolean }>;
  /** Connects WhatsApp with the business's own Meta keys (T80). */
  connectWhatsAppWithKeys(
    input: {
      profileId: string;
      accessToken: string;
      wabaId: string;
      phoneNumberId: string;
      pin?: string;
    } & CallOptions,
  ): Promise<{ accountId: string; username: string }>;
  /**
   * Connects Meta ads from the brand's Facebook account (classic login, T79). Returns the
   * `metaads` connection when no consent is needed, otherwise Meta's consent link.
   */
  connectMetaAds(
    input: { profileId: string; facebookAccountId: string; redirectUrl: string } & CallOptions,
  ): Promise<{ connectionId: string } | { authUrl: string }>;
  /**
   * Connects LinkedIn or Pinterest ads (T79b). The ads connection reuses the posting account's
   * sign-in, so normally no screen is shown; `needsReconnect` when the posting account has to
   * sign in again first (its token can't reach ad accounts). We never follow a partner link here.
   */
  connectSameTokenAds(
    input: {
      profileId: string;
      platform: "linkedin" | "pinterest";
      postingAccountId: string;
      redirectUrl: string;
    } & CallOptions,
  ): Promise<{ connectionId: string } | { needsReconnect: true }>;
  /**
   * T72: a fresh link to one attachment of an inbound message (Instagram, Facebook, Telegram:
   * a short-lived platform CDN link). Null when the platform has nothing to give back.
   */
  getMessageAttachmentUrl(
    input: {
      accountId: string;
      conversationId: string;
      platformMessageId: string;
      index: number;
    } & CallOptions,
  ): Promise<string | null>;
  /**
   * T79c: connects ChatGPT ads with a key from ChatGPT Ads Manager (no sign-in screen). The key is
   * passed straight through and never kept or logged by Waggle.
   */
  connectOpenAiAds(
    input: { profileId: string; apiKey: string } & CallOptions,
  ): Promise<{ connectionId: string; name: string }>;
  /** T79c: creates an ad from scratch (`POST /v1/ads/create`); sent once, never retried. */
  createAd(
    input: { body: Record<string, unknown> } & CallOptions,
  ): Promise<{ id: string; status: AdCampaignStatus }>;
  /** T79c: replaces a campaign's spend cap (`PUT /v1/ads/campaigns/{id}`, `budget`). */
  setAdCampaignBudget(
    input: {
      campaignId: string;
      platform: string;
      amount: number;
      type: "daily";
    } & CallOptions,
  ): Promise<void>;
  /** The profile's ads connections. */
  listAdConnections(input: { profileId: string } & CallOptions): Promise<AdConnection[]>;
  listAdAccounts(input: { connectionId: string } & CallOptions): Promise<AdAccount[]>;
  /** Boosts a published post (`POST /v1/ads/boost`); never retried without the same key. */
  boostPost(
    input: { body: Record<string, unknown>; idempotencyKey: string } & CallOptions,
  ): Promise<{ id: string; status: AdCampaignStatus }>;
  listAdCampaigns(input: { connectionId: string } & CallOptions): Promise<AdCampaignSummary[]>;
  setAdCampaignStatus(
    input: { campaignId: string; platform: string; status: "active" | "paused" } & CallOptions,
  ): Promise<void>;
  listAdRules(input: { connectionId: string } & CallOptions): Promise<AdRuleSummary[]>;
  createAdRule(input: { body: Record<string, unknown> } & CallOptions): Promise<{ id: string }>;
  setAdRuleEnabled(input: { id: string; enabled: boolean } & CallOptions): Promise<void>;
  deleteAdRule(input: { id: string } & CallOptions): Promise<void>;
  /** A Facebook Page's lead forms (T78c). */
  listLeadForms(input: { accountId: string } & CallOptions): Promise<LeadForm[]>;
  /** Creates a lead form on the Page (Meta shape; never retried: not idempotent upstream). */
  createLeadForm(input: { body: Record<string, unknown> } & CallOptions): Promise<{ id: string }>;
  /** Leads from these accounts' forms, newest first. */
  listAdLeads(
    input: { accountIds: string[]; status?: AdLeadStatus } & CallOptions,
  ): Promise<AdLead[]>;
  updateAdLeadStatus(input: { id: string; status: AdLeadStatus } & CallOptions): Promise<void>;
  /** The brand's broadcasts, newest first (T78b). */
  listBroadcasts(input: { profileId: string } & CallOptions): Promise<Broadcast[]>;
  /**
   * A WhatsApp broadcast to everyone subscribed (with `tag`, only them), filled from that
   * audience; returns how many it will reach.
   */
  createWhatsAppBroadcast(
    input: {
      profileId: string;
      accountId: string;
      name: string;
      template: { name: string; language: string; nameVariable: boolean };
      tag: string | null;
    } & CallOptions,
  ): Promise<{ id: string; recipients: number }>;
  /** Sends now, or at `at` (ISO). */
  startBroadcast(input: { id: string; at: string | null } & CallOptions): Promise<void>;
  cancelBroadcast(input: { id: string } & CallOptions): Promise<void>;
  /**
   * The brand's contacts, newest first, 50 a page (T78a). `subscribed` keeps only those who
   * agreed to messages (true) or only those who didn't (false).
   */
  listContacts(
    input: {
      profileId: string;
      search?: string;
      tag?: string;
      subscribed?: boolean;
      skip?: number;
    } & CallOptions,
  ): Promise<{ contacts: Contact[]; total: number }>;
  /** One contact; with `channel`, reachable there (e.g. a WhatsApp number). */
  createContact(
    input: {
      profileId: string;
      name: string;
      email?: string;
      tags: string[];
      subscribed: boolean;
      channel?: { accountId: string; platform: string; identifier: string };
    } & CallOptions,
  ): Promise<{ id: string }>;
  /**
   * Up to 1,000 at once; with `accountId`, each row's `identifier` is its handle there. Zernio's
   * bulk import has no `isSubscribed` and answers no ids: set it afterwards with `updateContact`,
   * finding the rows by a tag they all carry.
   */
  importContacts(
    input: {
      profileId: string;
      accountId?: string;
      rows: { name: string; identifier?: string; email?: string; tags: string[] }[];
    } & CallOptions,
  ): Promise<{ created: number; skipped: number; errors: number }>;
  /** Change a contact's tags or whether they agreed to get messages. */
  updateContact(
    input: { id: string; tags?: string[]; subscribed?: boolean } & CallOptions,
  ): Promise<void>;
  /** The brand's sequences (T77c, `GET /v1/sequences`). */
  listSequences(input: { profileId: string } & CallOptions): Promise<Sequence[]>;
  /** Creates a sequence as a draft. */
  createSequence(
    input: {
      profileId: string;
      accountId: string;
      platform: string;
      name: string;
      steps: SequenceStep[];
      exitOnReply: boolean;
      exitOnUnsubscribe: boolean;
    } & CallOptions,
  ): Promise<{ id: string }>;
  setSequenceActive(input: { id: string; active: boolean } & CallOptions): Promise<void>;
  deleteSequence(input: { id: string } & CallOptions): Promise<void>;
  /** Adds contacts (Zernio contact ids); people already in it or not reachable there fail. */
  enrollInSequence(
    input: { id: string; contactIds: string[] } & CallOptions,
  ): Promise<{ enrolled: number; failed: number }>;
  /** Ids of the brand's subscribed contacts with a tag on one account (up to 1,000). */
  listContactIdsByTag(
    input: { profileId: string; accountId: string; tag: string } & CallOptions,
  ): Promise<string[]>;
  /** The brand's chat flows (T77b, `GET /v1/workflows`). */
  listWorkflows(input: { profileId: string } & CallOptions): Promise<ChatFlow[]>;
  /** Creates a flow as a draft (`POST /v1/workflows`). */
  createWorkflow(
    input: {
      profileId: string;
      accountId: string;
      platform: string;
      name: string;
      description?: string;
      graph: WorkflowGraph;
    } & CallOptions,
  ): Promise<{ id: string }>;
  /** Turns a flow on (`/activate`) or pauses it (`/pause`). */
  setWorkflowActive(input: { id: string; active: boolean } & CallOptions): Promise<void>;
  deleteWorkflow(input: { id: string } & CallOptions): Promise<void>;
  /** The brand's comment-to-DM automations (T77a). */
  listCommentAutomations(input: { profileId: string } & CallOptions): Promise<CommentAutomation[]>;
  createCommentAutomation(
    input: {
      profileId: string;
      automation: CommentAutomationInput;
      isActive: boolean;
    } & CallOptions,
  ): Promise<{ id: string }>;
  /** Edits an automation; any field left out stays as it is. */
  updateCommentAutomation(
    input: {
      id: string;
      automation?: CommentAutomationInput;
      isActive?: boolean;
    } & CallOptions,
  ): Promise<void>;
  deleteCommentAutomation(input: { id: string } & CallOptions): Promise<void>;
  /** The latest comments it acted on, newest first, and how many comments matched no keyword. */
  listCommentAutomationLogs(
    input: { id: string; limit?: number; skip?: number } & CallOptions,
  ): Promise<{ entries: CommentAutomationLogEntry[]; misses: number; hasMore: boolean }>;
  /**
   * A dry run of a comment-to-DM automation on a sample comment (Teach redesign part 2, decision
   * 16): `text` is the comment, `platformPostId` its post (left out: any post). Nothing is sent.
   */
  testCommentAutomation(
    input: { id: string; text: string; platformPostId?: string } & CallOptions,
  ): Promise<AutomationTestDecision>;
  /** The brand's default queue, or null when it has none yet (T75). */
  getQueue(input: { profileId: string } & CallOptions): Promise<PostingQueue | null>;
  /** Replaces the brand's default queue (creates it the first time). */
  saveQueue(
    input: {
      profileId: string;
      timezone: string;
      slots: { dayOfWeek: number; time: string }[];
    } & CallOptions,
  ): Promise<PostingQueue>;
  /**
   * Checks a post against each platform's real rules without publishing
   * (`POST /v1/tools/validate/post`, same body as createPost). The composer's last check.
   */
  validatePost(
    input: Omit<CreatePostInput, "publishAt" | "idempotencyKey"> & CallOptions,
  ): Promise<PostValidation>;
  /** Checks one media link before it's used in a post (`POST /v1/tools/validate/media`). */
  validateMedia(input: { url: string } & CallOptions): Promise<MediaCheck>;
  /**
   * Uploads one image for a post: `POST /v1/media/presign` then a PUT of the bytes to the
   * returned `uploadUrl`. Returns the public URL to pass in `CreatePostInput.mediaUrls`.
   */
  /**
   * A presigned upload for the browser to PUT a file to (videos: too big for our server). The
   * storage allows any origin (checked 12 Nov 2026). `uploadUrl` lasts 1 hour; the file at
   * `publicUrl` 7 days until a post uses it.
   */
  presignMedia(
    input: { filename: string; contentType: string; size: number } & CallOptions,
  ): Promise<{ uploadUrl: string; publicUrl: string }>;
  /** A Pinterest account's boards (`GET /v1/accounts/{accountId}/pinterest-boards`, T64). */
  listPinterestBoards(
    input: { accountId: string } & CallOptions,
  ): Promise<{ id: string; name: string }[]>;
  uploadMedia(
    input: {
      filename: string;
      contentType: string;
      bytes: Uint8Array;
    } & CallOptions,
  ): Promise<{ publicUrl: string }>;
  /**
   * Retries a failed or partial post (`POST /v1/posts/{postId}/retry`): only the platforms that
   * didn't publish are tried again, so an account that already has the post never gets it twice.
   * The answer is the post's status and each platform's result.
   */
  retryPost(
    input: { postId: string; idempotencyKey: string } & CallOptions,
  ): Promise<{ status: ProviderPostStatus; results: PostPlatformResult[] }>;
  /**
   * Changes a planned post (`PUT /v1/posts/{postId}`, docs.zernio.com/posts/update-post): text,
   * files, accounts, per-platform choices or time. Zernio checks it like a new post (400).
   */
  updatePost(
    input: UpdatePostInput & CallOptions,
  ): Promise<{ status: ProviderPostStatus; scheduledFor: string | null }>;
  /**
   * Changes the text of a post that already went out, on one platform and account
   * (`POST /v1/posts/{postId}/edit`, docs.zernio.com/posts/edit-post). Text only; not on
   * Instagram, TikTok, Threads, Bluesky or Snapchat.
   */
  editPublishedPost(
    input: { postId: string; platform: string; accountId?: string; content: string } & CallOptions,
  ): Promise<{ url: string | null }>;
  /** Cancels a scheduled post (`DELETE /v1/posts/{postId}`). */
  deletePost(input: { postId: string } & CallOptions): Promise<void>;
  /**
   * Removes a published post from one platform (`POST /v1/posts/{postId}/unpublish`, T75c).
   * Not on Instagram, TikTok or Snapchat; permanent on YouTube.
   */
  unpublishPost(
    input: { postId: string; platform: string; accountId?: string } & CallOptions,
  ): Promise<void>;
  /** `postId` is the Zernio post id or the platform's post id. */
  replyToComment(
    input: {
      accountId: string;
      postId: string;
      commentId: string;
      message: string;
      idempotencyKey: string;
    } & CallOptions,
  ): Promise<{ providerReplyId: string }>;
  /**
   * Hides a comment on its post (`POST /v1/inbox/comments/{postId}/{commentId}/hide`, T40): only
   * the commenter and the account see it. `unhideComment` is `DELETE` on the same path. A comment
   * that no longer exists answers 400 (code PLATFORM_API_ERROR).
   */
  hideComment(
    input: { accountId: string; postId: string; commentId: string } & CallOptions,
  ): Promise<void>;
  unhideComment(
    input: { accountId: string; postId: string; commentId: string } & CallOptions,
  ): Promise<void>;
  /**
   * Answers a comment in the commenter's DMs (`POST /v1/inbox/comments/{postId}/{commentId}/
   * private-reply`, T41). Meta allows one per comment, within 7 days; a second answers 400 with
   * `privateReplyConsumed`. No idempotency key: that single use is what stops a double send.
   */
  sendPrivateReply(
    input: {
      accountId: string;
      postId: string;
      commentId: string;
      message: string;
    } & CallOptions,
  ): Promise<{ providerMessageId: string }>;
  /** What the account says it is (AccountCategory). Never throws: failures give the empty info. */
  getAccountCategory(
    input: {
      accountId: string;
      platform: string;
      /** Instagram: the account's own handle (business discovery looks up by username). */
      username?: string | null;
    } & CallOptions,
  ): Promise<AccountCategory>;
  /**
   * The account's public profile on any platform (AccountProfile). Never throws: failures give
   * the empty profile, and setup goes on without it.
   */
  getAccountProfile(
    input: {
      accountId: string;
      platform: string;
      username?: string | null;
    } & CallOptions,
  ): Promise<AccountProfile>;
  /**
   * The account's public business info (decision 7). null when the platform has none we can
   * read: not Facebook or Instagram, or an Instagram account connected with Instagram Login
   * (business discovery needs Facebook Login; Zernio answers 400).
   */
  getBusinessProfile(
    input: {
      accountId: string;
      platform: string;
      /** Instagram: the account's own handle (business discovery looks up by username). */
      username?: string | null;
      /** Instagram: how many recent captions to read. */
      captions?: number;
    } & CallOptions,
  ): Promise<BusinessProfile | null>;
  /**
   * An account's reviews, newest first (`GET /v1/inbox/reviews?platform=…&accountId=…`).
   * Facebook (T42) sends no review webhooks, so the job polls this; Google (T61) uses it to check
   * an uncertain reply. `platform` defaults to facebook. Zernio caches each listing ~60 s.
   */
  listReviews(
    input: { accountId: string; platform?: string; limit?: number } & CallOptions,
  ): Promise<ProviderReview[]>;
  // Analytics reads (T48). Called by the sync job only; pages read the stored copies.
  /** `GET /v1/analytics/dashboard` for one window, with the previous window to compare. */
  getAnalyticsDashboard(
    input: {
      profileId: string;
      fromDate: string;
      toDate: string;
      platform?: SocialPlatform;
    } & CallOptions,
  ): Promise<DashboardSummary>;
  /** `GET /v1/analytics`: posts published in the window with lifetime numbers, one page. */
  listPostAnalytics(
    input: { profileId: string; fromDate: string; toDate: string; page: number } & CallOptions,
  ): Promise<{ posts: ProviderPostMetrics[]; pages: number }>;
  /** `GET /v1/accounts/follower-stats`, daily (refreshed once a day upstream). */
  getFollowerStats(
    input: { profileId: string; fromDate: string; toDate: string } & CallOptions,
  ): Promise<FollowerSeries[]>;
  /**
   * Google Business Profile's performance report (T76): metric name → total over the window
   * (`GET /v1/analytics/googlebusiness/performance`; 2–3 days behind).
   */
  getGoogleBusinessPerformance(
    input: { accountId: string; fromDate: string; toDate: string } & CallOptions,
  ): Promise<Record<string, number>>;
  // ---------- Google listing edits (T88; lib/social/google-listing.ts) ----------
  /** The listing's name, category, hours, holiday hours and services (`GET gmb-location-details`). */
  getGoogleListing(input: { accountId: string } & CallOptions): Promise<GoogleListing>;
  /** Replaces the weekly hours and/or the holiday hours (`PUT gmb-location-details`, updateMask). */
  updateGoogleHours(
    input: { accountId: string; hours?: HoursPeriod[]; specialHours?: SpecialDay[] } & CallOptions,
  ): Promise<void>;
  /** Replaces the whole service list (`PUT gmb-services`; Google has no per-item update). */
  replaceGoogleServices(
    input: { accountId: string; services: ListingService[] } & CallOptions,
  ): Promise<ListingService[]>;
  listGooglePhotos(input: { accountId: string } & CallOptions): Promise<ListingPhoto[]>;
  /** Adds a photo Google fetches from a public URL (`POST gmb-media`). */
  addGooglePhoto(
    input: {
      accountId: string;
      url: string;
      category: PhotoCategory;
      description?: string | null;
    } & CallOptions,
  ): Promise<{ id: string | null }>;
  deleteGooglePhoto(input: { accountId: string; photoId: string } & CallOptions): Promise<void>;
  /** The yes/no attributes Google offers for the listing's category, with their values. */
  getGoogleAttributes(input: { accountId: string } & CallOptions): Promise<ListingAttribute[]>;
  updateGoogleAttributes(
    input: { accountId: string; values: { id: string; value: boolean }[] } & CallOptions,
  ): Promise<void>;
  /** The listing's action links (Book, Order...), `GET gmb-place-actions`. */
  listGoogleBookLinks(input: { accountId: string } & CallOptions): Promise<BookLink[]>;
  /** Creates the Book link, or changes it when `name` is given. */
  setGoogleBookLink(
    input: { accountId: string; url: string; type: BookType; name?: string } & CallOptions,
  ): Promise<BookLink>;
  deleteGoogleBookLink(input: { accountId: string; name: string } & CallOptions): Promise<void>;
  /** `GET /v1/analytics/best-time`: slots by average engagement, best first (UTC hours). */
  getBestTimeToPost(input: { profileId: string } & CallOptions): Promise<BestTimeSlot[]>;
  /** Instagram (age, gender, city, country) or Facebook (country, city) follower breakdown. */
  getDemographics(
    input: { accountId: string; platform: SocialPlatform } & CallOptions,
  ): Promise<Demographics | null>;
  /** Instagram followers online per hour, last 30 days. */
  getOnlineFollowers(input: { accountId: string } & CallOptions): Promise<OnlineFollowers | null>;
  /** `GET /v1/analytics/post-timeline`: a post's numbers day by day. */
  getPostTimeline(
    input: { postId: string; fromDate?: string; toDate?: string } & CallOptions,
  ): Promise<PostTimelinePoint[]>;
  /** Public reply under a review (`POST /v1/inbox/reviews/{reviewId}/reply`, Idempotency-Key). */
  replyToReview(
    input: {
      accountId: string;
      reviewId: string;
      message: string;
      idempotencyKey: string;
    } & CallOptions,
  ): Promise<{ providerReplyId: string }>;
  /**
   * `template` (WhatsApp, T67): send an approved template instead of free text, the only kind
   * WhatsApp allows 24 hours after the customer's last message. `message` is then the rendered
   * text, for our records only.
   */
  sendDm(
    input: {
      accountId: string;
      conversationId: string;
      message: string;
      idempotencyKey: string;
      template?: { name: string; language: string; params: string[] };
    } & CallOptions,
  ): Promise<{ providerMessageId: string }>;
  /** A WhatsApp account's templates, read live from Meta (`GET /v1/whatsapp/templates`). */
  listWhatsAppTemplates(input: { accountId: string } & CallOptions): Promise<WhatsAppTemplate[]>;
  /** A new template, sent to Meta for review (`POST /v1/whatsapp/templates`). */
  createWhatsAppTemplate(
    input: {
      accountId: string;
      name: string;
      category: "UTILITY" | "MARKETING";
      language: string;
      body: string;
      /** One example per {{n}}, for Meta's reviewers. */
      examples: string[];
    } & CallOptions,
  ): Promise<{ id: string; status: string }>;
  /** Newest first. Used to reconcile an ambiguous send before retrying (rule 7). */
  listConversationMessages(
    input: {
      conversationId: string;
      accountId: string;
      limit?: number;
    } & CallOptions,
  ): Promise<ProviderMessage[]>;
  /** Replies to one comment (Instagram/Facebook). Used to reconcile an ambiguous comment reply. */
  listCommentReplies(
    input: {
      accountId: string;
      postId: string;
      commentId: string;
      limit?: number;
    } & CallOptions,
  ): Promise<ProviderCommentReply[]>;
  getAccountsHealth(input: { profileId: string }): Promise<AccountsHealthReport>;
  /**
   * 25 Nov: whether Zernio still has this account (`GET /v1/accounts/{accountId}/health`):
   * false only on a 404; any other failure throws.
   */
  accountExists(input: { accountId: string } & CallOptions): Promise<boolean>;
  /**
   * T57: each connected account's profile picture (`GET /v1/accounts?profileId=`,
   * `SocialAccount.profilePicture`, null when the platform gives none).
   */
  listAccountPictures(input: { profileId: string }): Promise<AccountPicture[]>;
  /**
   * Offboarding (T21): removes an account from Zernio (`DELETE /v1/accounts/{accountId}`; a
   * 1-hour grace period keeps it restorable on Zernio's side). An account already gone (404)
   * counts as done.
   */
  disconnectAccount(input: { accountId: string } & CallOptions): Promise<void>;
  /**
   * Offboarding (T21): deletes the brand's profile (`DELETE /v1/profiles/{profileId}`). Zernio
   * refuses (400) while any account is still connected to it. Already gone (404) is done.
   */
  deleteProfile(input: { profileId: string } & CallOptions): Promise<void>;
  /** Recent posts of an account that have comments (`GET /v1/inbox/comments`), newest first. */
  listCommentedPosts(
    input: {
      accountId: string;
      since: Date;
      limit?: number;
    } & CallOptions,
  ): Promise<{ postId: string }[]>;
  /** A post's top-level comments (`GET /v1/inbox/comments/{postId}`). */
  listPostComments(
    input: {
      accountId: string;
      postId: string;
      limit?: number;
    } & CallOptions,
  ): Promise<ProviderComment[]>;
  /**
   * First-connect catch-up: one page of an account's commented posts created since `since`
   * (`GET /v1/inbox/comments`, default sort so `nextCursor` is coherent; docs.zernio.com
   * /comments/list-inbox-comments). A page can be empty while `nextCursor` is set.
   */
  listCommentedPostsPage(
    input: {
      accountId: string;
      since: Date;
      cursor?: string | null;
      limit?: number;
    } & CallOptions,
  ): Promise<{
    postIds: string[];
    /** The same posts with their captions (`content`), for the first-connect reveal's labels. */
    posts?: { id: string; caption: string | null }[];
    nextCursor: string | null;
  }>;
  /**
   * First-connect catch-up: one page of a post's top-level comments, with whether the account
   * already replied inline (`GET /v1/inbox/comments/{postId}`, `pagination.cursor`;
   * docs.zernio.com/comments/get-inbox-post-comments).
   */
  listPostCommentsPage(
    input: {
      accountId: string;
      postId: string;
      cursor?: string | null;
      limit?: number;
    } & CallOptions,
  ): Promise<{ comments: ProviderComment[]; nextCursor: string | null }>;
  /**
   * Quiet accounts (approved 4 Dec): one page of the posts on the account itself, newest first,
   * read live from the platform, including posts not made through Zernio
   * (`GET /v1/accounts/{accountId}/posts`; docs.zernio.com/accounts/get-account-posts, read 4 Dec).
   * `limit` up to 100 (25 by default); `nextCursor` is null on the last page.
   */
  listAccountPosts(
    input: { accountId: string; cursor?: string | null; limit?: number } & CallOptions,
  ): Promise<{ posts: AccountPost[]; nextCursor: string | null }>;
  /**
   * First-connect catch-up: an account's DM conversations, most recently updated first, one page
   * of up to 100 (`GET /v1/inbox/conversations`; Zernio has no further pages for this call).
   * Throws a SocialProviderError with code DM_ACCESS_MISSING when Zernio couldn't read the
   * account's messages (see isDmAccessMissing).
   */
  listConversations(
    input: { accountId: string; limit?: number } & CallOptions,
  ): Promise<ProviderConversation[]>;
  /** `GET /v1/usage?range=cycle&groupBy=profile`; null where usage isn't available (mock). */
  getUsageByProfile(input?: CallOptions): Promise<ProviderUsage | null>;
  /**
   * One conversion for the ad platforms, sent from the server (14 Dec): Zernio forwards it to the
   * destinations linked on the profile (Meta's Conversions API for Waggle's own ads). Email and
   * ids go in plain text; Zernio hashes them before they leave it.
   */
  trackConversion(input: ServerConversion & CallOptions): Promise<void>;
  /** A cheap read (list one profile). Throws like any call; used to see whether a pause ended. */
  ping(): Promise<void>;
}

export interface ProviderErrorInfo {
  title: string | null;
  body: string | null;
  helpUrl: string | null;
  steps: string[];
}

/** A conversion sent server to server (docs.zernio.com: POST /v1/events). */
export interface ServerConversion {
  profileId: string;
  eventName: "CompleteRegistration" | "StartTrial" | "Subscribe";
  /** The same id the browser tag sends, so the ad platform counts the conversion once. */
  eventId: string;
  /** Unix seconds. */
  eventTime: number;
  sourceUrl: string;
  value?: number;
  currency?: string;
  user: {
    email?: string;
    externalId: string;
    ipAddress?: string;
    userAgent?: string;
    clickIds?: { fbc?: string; fbp?: string; ttclid?: string; ttp?: string };
  };
  /** A platform test code: the event shows under the platform's test events and isn't counted. */
  testCode?: string;
}

export class SocialProviderError extends Error {
  constructor(
    message: string,
    readonly details: {
      /** HTTP status; undefined for network errors and timeouts. */
      status?: number;
      code?: string;
      /**
       * The request may have taken effect (5xx, timeout, network error).
       * Reconcile before retrying a send.
       */
      ambiguous: boolean;
      retryAfterSeconds?: number;
      /** Private reply (T41): this comment's one DM is spent, by this call or an earlier one. */
      privateReplyConsumed?: boolean;
      /** The provider's own fix for a failed connect (email: `details.title/body/guidance`). */
      info?: ProviderErrorInfo;
    },
  ) {
    super(message);
    this.name = "SocialProviderError";
  }
}
export type { WhatsAppTemplate } from "./whatsapp-templates";

/**
 * First connect (20 Nov): listing an account's conversations answers 200 even when that account
 * failed: Zernio reports it in `meta.failedAccounts` (with `retryAfter` for a rate limit) or, for
 * an account "not enabled" for messages, in `meta.accountsSkipped`
 * (docs.zernio.com/messages/list-inbox-conversations). Either one, except a rate limit, means
 * Waggle can't read the DMs: the adapter throws this code.
 */
export const DM_ACCESS_MISSING = "DM_ACCESS_MISSING";
export const isDmAccessMissing = (error: unknown): boolean =>
  error instanceof SocialProviderError && error.details.code === DM_ACCESS_MISSING;
