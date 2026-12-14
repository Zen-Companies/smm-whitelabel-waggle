import { createHash } from "node:crypto";
import { mockSampleInbox } from "./mock-sample";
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
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  AutomationTestDecision,
  AccountPost,
  FacebookPage,
  FacebookUserProfile,
  AccountCategory,
  AccountProfile,
  AccountsHealthReport,
  AccountPicture,
  CreatePostInput,
  UpdatePostInput,
  ProviderComment,
  ProviderCommentReply,
  ProviderConversation,
  ProviderLog,
  ProviderLogType,
  ProviderMessage,
  ProviderReview,
  BusinessProfile,
  ProviderPostStatus,
  MediaCheck,
  PostValidation,
  PostPlatformResult,
  ProviderUsage,
  ServerConversion,
  SocialPlatform,
  SocialProvider,
  PostingQueue,
  AdAccount,
  SmsOnNumber,
  SmsRegistration,
  RcsAgentView,
  BlogArticleView,
  ProductView,
  DriveItem,
  ImessageSenderView,
  VoiceSettings,
  OwnedNumber,
  PhoneCountry,
  PhoneNumberType,
  PurchaseResult,
  CalendarEventSummary,
  EmailDiscovery,
  Integration,
  SiteKeys,
  AdCampaignSummary,
  AdConnection,
  AdLead,
  AdRuleSummary,
  AdLeadStatus,
  Broadcast,
  LeadForm,
  ChatFlow,
  Contact,
  Sequence,
  SequenceStep,
  CommentAutomation,
  CommentAutomationInput,
  WorkflowGraph,
  CommentAutomationLogEntry,
} from "./types";
import { matchedKeyword } from "./keyword-match";
import { platformLabel, platformOf } from "./platforms";
import {
  DM_ACCESS_MISSING,
  EMPTY_ACCOUNT_CATEGORY,
  EMPTY_ACCOUNT_PROFILE,
  postMediaOf,
  SocialProviderError,
} from "./types";
import type { WhatsAppTemplate } from "./whatsapp-templates";
import {
  MOCK_BEST_TIMES,
  mockDashboard,
  mockDemographics,
  mockFollowerSeries,
  mockOnlineFollowers,
  mockPosts,
  mockTimeline,
} from "./mock-analytics";

// SOCIAL_PROVIDER_MODE=mock (CLAUDE.md rule 14): a stand-in for Zernio for tests and local smoke
// tests. Nothing leaves the process. Ids are derived from the input, so a retry with the same
// idempotency key gets the same id, like Zernio's replay.
/** The mock's Facebook sign-in token (headless connect); anything else is refused. */
const MOCK_FB_TEMP = "mock_fb_temp_";

const idFrom = (prefix: string, ...parts: string[]) =>
  `${prefix}_${createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 24)}`;

export interface MockSend {
  kind: "comment" | "dm" | "private_reply" | "review";
  accountId: string;
  targetId: string;
  idempotencyKey: string;
  providerId: string;
  /** Kept in memory for assertions only; never logged (rule 10). */
  message: string;
}

/** Where mock-mode post images live; served by /api/mock-media/[name] (mock mode only). */
export const MOCK_MEDIA_DIR = join(tmpdir(), "ai-receptionist-mock-media");
const MEDIA_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "video/x-m4v": "m4v",
};

const DEMO_PROFILE_PREFIX = "demo_profile_";

/** The demo café's customers (scripts/demo-seed.ts), as contacts. Oldest last. */
const DEMO_CONTACTS: Omit<Contact, "id" | "email" | "lastMessageAt">[] = [
  {
    name: "Liza Tan",
    tags: ["regular"],
    subscribed: true,
    platform: "instagram",
    identifier: "@lizatan",
  },
  { name: "aisha.k", tags: [], subscribed: true, platform: "instagram", identifier: "@aisha.k" },
  {
    name: "Rico Villanueva",
    tags: ["regular"],
    subscribed: true,
    platform: "facebook",
    identifier: "Rico Villanueva",
  },
  { name: "jen.dc", tags: [], subscribed: false, platform: "instagram", identifier: "@jen.dc" },
  {
    name: "Carlo Mendoza",
    tags: ["events"],
    subscribed: true,
    platform: "instagram",
    identifier: "@carlo.mendoza",
  },
  {
    name: "mika.reyes",
    tags: [],
    subscribed: true,
    platform: "instagram",
    identifier: "@mika.reyes",
  },
  {
    name: "Ana Gomez",
    tags: ["events", "regular"],
    subscribed: true,
    platform: "whatsapp",
    identifier: "+639175550142",
  },
  {
    name: "Joel Ramos",
    tags: ["regular"],
    subscribed: true,
    platform: "whatsapp",
    identifier: "+639175550187",
  },
];

export class MockSocialProvider implements SocialProvider {
  readonly sends: MockSend[] = [];
  readonly posts = new Map<string, CreatePostInput & { status: ProviderPostStatus | "deleted" }>();

  constructor(
    private readonly appUrl = process.env.APP_URL ?? "http://localhost:3000",
    /** Local only (MOCK_SAMPLE_INBOX=1): connect adds an account with a made-up café's inbox. */
    private readonly opts: { sampleInbox?: boolean } = {},
  ) {}

  /** Sample-inbox mode: the accounts a mock connect added, per profile. */
  private sampleAccounts = new Map<string, { accountId: string; platform: string }[]>();

  async createProfile(input: { name: string; externalId: string }) {
    return { profileId: idFrom("mock_profile", input.externalId), alreadyExisted: false };
  }

  /** Sends the browser straight back to the app; no account is connected. */
  /** Zernio's dry run, from the registry's rules (the real one checks more). */
  async validatePost(
    input: Omit<CreatePostInput, "publishAt" | "idempotencyKey">,
  ): Promise<PostValidation> {
    const media = postMediaOf(input).length;
    const errors: PostValidation["errors"] = [];
    for (const t of input.targets) {
      const rules = platformOf(t.platform)?.post;
      const name = platformLabel(t.platform);
      const text = input.extras?.[t.platform]?.customContent ?? input.content;
      if (!rules) errors.push({ platform: t.platform, message: `${name} does not support posts.` });
      else if (rules.mediaRequired && media === 0)
        errors.push({ platform: t.platform, message: `${name} requires media.` });
      else if (text.length > rules.textMax)
        errors.push({ platform: t.platform, message: `${name} text is too long.` });
    }
    return { valid: errors.length === 0, errors, warnings: [] };
  }

  /**
   * Like Zernio's media check, from the link alone: https only, no localhost or private hosts,
   * "unreachable" or "webpage" in the link fails, and the extension decides image or video.
   */
  async validateMedia(input: { url: string }): Promise<MediaCheck> {
    const bad = (code: string, error: string): MediaCheck => ({
      valid: false,
      code,
      error,
      type: null,
      format: null,
      size: null,
      platformLimits: {},
    });
    let url: URL;
    try {
      url = new URL(input.url);
    } catch {
      return bad("MEDIA_URL_NOT_ALLOWED", "Not a URL.");
    }
    if (url.protocol !== "https:" || /^(localhost|127\.|10\.|192\.168\.)/.test(url.hostname)) {
      return bad("MEDIA_URL_NOT_ALLOWED", "Not a public HTTPS URL.");
    }
    if (/unreachable/.test(url.pathname)) return bad("MEDIA_URL_UNREACHABLE", "HTTP 404.");
    if (/webpage/.test(url.pathname)) {
      return bad("MEDIA_URL_UNREACHABLE", "The link returned a web page, not a file.");
    }
    const ext = url.pathname.split(".").pop()?.toLowerCase() ?? "";
    const video = ["mp4", "mov", "webm", "m4v"].includes(ext);
    const drive = url.hostname === "drive.google.com";
    return {
      valid: true,
      code: null,
      error: null,
      type: video ? "video" : "image",
      format: video ? ext : drive ? "jpeg" : ext || "jpeg",
      size: video ? 20_000_000 : 400_000,
      platformLimits: {
        instagram: { withinLimit: true, limitFormatted: video ? "300 MB" : "8.0 MB" },
        facebook: { withinLimit: true, limitFormatted: video ? "1.0 GB" : "4.0 MB" },
        bluesky: { withinLimit: video ? false : true, limitFormatted: video ? "50 MB" : "977 KB" },
      },
    };
  }

  async getConnectUrl(input: {
    platform: SocialPlatform;
    profileId: string;
    redirectUrl: string;
    headless?: boolean;
  }) {
    const url = new URL(input.redirectUrl);
    // Headless Facebook (8 Dec): back as Zernio sends it, ready for Waggle's own Page picker.
    // `userProfile` is percent-encoded once before being set, so twice on the wire, like Zernio.
    if (input.headless && input.platform === "facebook") {
      url.searchParams.set("step", "select_page");
      url.searchParams.set("profileId", input.profileId);
      url.searchParams.set("tempToken", `${MOCK_FB_TEMP}${idFrom("t", input.profileId).slice(-8)}`);
      url.searchParams.set(
        "userProfile",
        encodeURIComponent(JSON.stringify({ id: "mock_fb_user", name: "Sam Reyes" })),
      );
      url.searchParams.set("connect_token", "mock_connect_token");
      return { authUrl: url.toString() };
    }
    if (this.opts.sampleInbox) this.addSampleAccount(input.profileId, input.platform);
    url.searchParams.set("mock_connect", "1");
    return { authUrl: url.toString() };
  }

  /** The Pages Facebook "allowed" (tests may replace them: none, one, many). */
  facebookPages: FacebookPage[] = [
    {
      id: "mock_page_cafe",
      name: "Harbour Bean Café",
      username: "harbourbeancafe",
      category: "Coffee shop",
    },
    {
      id: "mock_page_roastery",
      name: "Harbour Bean Roastery",
      username: "hbroastery",
      category: "Food & beverage",
    },
    {
      id: "mock_page_photo",
      name: "Sam Reyes Photography",
      username: null,
      category: "Personal blog",
    },
  ];
  /** Facebook Pages connected per profile (listFacebookAccounts). */
  private facebookAccounts = new Map<
    string,
    { accountId: string; pageId: string; name: string }[]
  >();

  async listFacebookPages(input: { profileId: string; tempToken: string; connectToken: string }) {
    if (!input.tempToken.startsWith(MOCK_FB_TEMP)) {
      throw new SocialProviderError("Zernio listFacebookPages failed (401)", {
        status: 401,
        ambiguous: false,
      });
    }
    return { pages: this.facebookPages.map((p) => ({ ...p })), truncated: false };
  }

  async selectFacebookPage(input: {
    profileId: string;
    pageId: string;
    tempToken: string;
    connectToken: string;
    userProfile: FacebookUserProfile;
  }) {
    const page = this.facebookPages.find((p) => p.id === input.pageId);
    if (!input.tempToken.startsWith(MOCK_FB_TEMP) || !page) {
      throw new SocialProviderError("Zernio selectFacebookPage failed (400)", {
        status: 400,
        ambiguous: false,
      });
    }
    const accountId = idFrom("mock_facebook", input.profileId, page.id);
    const list = this.facebookAccounts.get(input.profileId) ?? [];
    if (!list.some((a) => a.accountId === accountId)) {
      this.facebookAccounts.set(input.profileId, [
        ...list,
        { accountId, pageId: page.id, name: page.name },
      ]);
    }
    // Sample-inbox mode: the app adopts it on its 20-second check, like any mock connect.
    if (this.opts.sampleInbox) this.addSampleAccount(input.profileId, "facebook", accountId);
    return { accountId, username: page.username, displayName: page.name };
  }

  async listFacebookAccounts(input: { profileId: string }) {
    return (this.facebookAccounts.get(input.profileId) ?? []).map((a) => ({ ...a }));
  }

  /** Telegram codes: "connected" on the second check (the owner sent it), else pending. */
  private telegramChecks = new Map<string, number>();
  private telegramCodes = new Map<string, string>();
  /** Accounts the mock connected itself (Telegram), per profile, for listAccountPictures. */
  private profileAccounts = new Map<string, string[]>();

  async startTelegramConnect(input: { profileId: string }) {
    const code = `ZRN-${idFrom("tg", input.profileId, String(Date.now())).slice(-6).toUpperCase()}`;
    this.telegramCodes.set(code, input.profileId);
    return {
      code,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      botUsername: "LateScheduleBot",
    };
  }

  async checkTelegramConnect(input: { code: string }) {
    if (input.code === "ZRN-EXPIRED") return { status: "expired" as const };
    const checks = (this.telegramChecks.get(input.code) ?? 0) + 1;
    this.telegramChecks.set(input.code, checks);
    if (checks < 2) return { status: "pending" as const };
    const accountId = idFrom("mock_telegram", input.code);
    const profileId = this.telegramCodes.get(input.code);
    if (profileId) {
      const list = this.profileAccounts.get(profileId) ?? [];
      if (!list.includes(accountId)) this.profileAccounts.set(profileId, [...list, accountId]);
    }
    return { status: "connected" as const, accountId, username: "Harbour Bean Channel" };
  }

  /** "wrong-pass" is refused like Zernio refuses a bad app password (401). */
  async connectBluesky(input: { profileId: string; identifier: string; appPassword: string }) {
    if (input.appPassword === "wrong-pass") {
      throw new SocialProviderError("Zernio connectBluesky failed (401)", {
        status: 401,
        ambiguous: false,
      });
    }
    const username = input.identifier.replace(/^@/, "");
    return {
      account: { accountId: idFrom("mock_bluesky", `${input.profileId}:${username}`), username },
    };
  }

  async createPost(
    input: CreatePostInput,
  ): Promise<{ providerPostId: string; status: ProviderPostStatus; scheduledFor?: string | null }> {
    const providerPostId = idFrom("mock_post", input.idempotencyKey);
    const queued = input.queueProfileId
      ? ((await this.getQueue({ profileId: input.queueProfileId }))?.nextSlots[0] ?? null)
      : null;
    const status: ProviderPostStatus = input.publishAt || queued ? "scheduled" : "publishing";
    if (!this.posts.has(providerPostId)) this.posts.set(providerPostId, { ...input, status });
    return {
      providerPostId,
      status,
      scheduledFor: queued ?? input.publishAt?.toISOString() ?? null,
    };
  }

  /** Sites connected with the owner's keys (T80), per profile. */
  private integrations = new Map<string, Integration[]>();

  async listIntegrations(input: { profileId: string; platforms: readonly string[] }) {
    return (this.integrations.get(input.profileId) ?? []).filter((i) =>
      input.platforms.includes(i.platform),
    );
  }

  async connectSiteWithKeys(input: { profileId: string; keys: SiteKeys }) {
    const k = input.keys;
    const name =
      k.kind === "shopify" ? k.shop : k.kind === "wordpress" ? k.siteUrl : "Your Webflow site";
    const id = idFrom(`mock_${k.kind}`, input.profileId, name);
    const list = (this.integrations.get(input.profileId) ?? []).filter((i) => i.id !== id);
    this.integrations.set(input.profileId, [...list, { id, platform: k.kind, name, active: true }]);
    return { accountId: id, name };
  }

  /** Texting (T82c): every number can text and needs a US registration. */
  private smsRegistrations: (SmsRegistration & { otp: string | null })[] = [];

  async enableSms(input: { numberId: string }): Promise<SmsOnNumber> {
    return {
      enabled: true,
      accountId: idFrom("mock_sms", input.numberId),
      notCapable: false,
      notReady: false,
      needsRegistration: true,
    };
  }

  async listSmsRegistrations(input: { phoneNumber: string }): Promise<SmsRegistration[]> {
    return this.smsRegistrations
      .filter((r) => r.phoneNumbers.includes(input.phoneNumber))
      .map((r) => {
        const { otp, ...rest } = r;
        void otp;
        return rest;
      });
  }

  async startSmsRegistration(input: { body: Record<string, unknown> }) {
    const type = input.body.registrationType as SmsRegistration["type"];
    const id = idFrom("mock_smsreg", String(this.smsRegistrations.length));
    const awaitingOtp = type === "sole_prop_10dlc";
    this.smsRegistrations.push({
      id,
      type,
      status: "pending",
      declineReason: null,
      awaitingOtp,
      phoneNumbers: (input.body.phoneNumbers as string[]) ?? [],
      otp: awaitingOtp ? "123456" : null,
    });
    return { id, status: "pending" as const, awaitingOtp };
  }

  async verifySmsRegistrationCode(input: { id: string; code: string }) {
    const r = this.smsRegistrations.find((x) => x.id === input.id);
    if (!r || r.otp !== input.code) {
      throw new SocialProviderError("mock verifySmsRegistrationOtp failed (400)", {
        status: 400,
        ambiguous: false,
      });
    }
    r.awaitingOtp = false;
  }

  async resendSmsRegistrationCode(input: { id: string }) {
    void input.id;
  }

  /** OneDrive (T84c): a folder with a photo and a video. */
  async listFiles(input: { accountId: string; folderId?: string; q?: string }) {
    void input.accountId;
    const all: DriveItem[] = input.folderId
      ? [
          {
            id: "f_img",
            name: "ube-cheesecake-hero.jpg",
            kind: "file",
            mimeType: "image/jpeg",
            size: 2_100_000,
          },
          {
            id: "f_vid",
            name: "barista-latte-art.mp4",
            kind: "file",
            mimeType: "video/mp4",
            size: 38_000_000,
          },
        ]
      : [
          { id: "d_mkt", name: "Marketing", kind: "folder", mimeType: null, size: null },
          {
            id: "f_menu",
            name: "menu-board-nov.png",
            kind: "file",
            mimeType: "image/png",
            size: 900_000,
          },
        ];
    const q = input.q?.toLowerCase();
    return q ? all.filter((f) => f.name.toLowerCase().includes(q)) : all;
  }

  async copyFileToMedia(input: { accountId: string; fileId: string; maxBytes: number }) {
    const files = [
      ...(await this.listFiles({ accountId: input.accountId })),
      ...(await this.listFiles({ accountId: input.accountId, folderId: "x" })),
    ];
    const f = files.find((x) => x.id === input.fileId && x.kind === "file");
    if (!f)
      throw new SocialProviderError("mock downloadFile failed (404)", {
        status: 404,
        ambiguous: false,
      });
    if ((f.size ?? 0) > input.maxBytes) {
      throw new SocialProviderError("mock downloadFile failed (413)", {
        status: 413,
        ambiguous: false,
      });
    }
    const contentType = f.mimeType ?? "application/octet-stream";
    const { publicUrl } = await this.uploadMedia({
      filename: f.name,
      contentType,
      bytes: new Uint8Array([1, 2, 3]),
    });
    return { publicUrl, contentType, name: f.name, size: f.size ?? 3 };
  }

  /** Shop (T84b): every Shopify site is a store with two products and one order. */
  stock = new Map<string, number>();

  async getStore(input: { accountId: string }) {
    if (!input.accountId.includes("shopify")) return null;
    return {
      accountId: input.accountId,
      platform: "shopify" as const,
      name: "Harbour Bean",
      domain: "harbourbean.myshopify.com",
      url: "https://harbourbean.example",
      currency: "PHP",
      capabilities: ["products.read", "inventory.read", "inventory.write", "orders.read"],
    };
  }

  async listProducts(input: { accountId: string }) {
    void input.accountId;
    const v = (id: string, title: string, amount: string, start: number | null) => ({
      id,
      title,
      price: { amount, currency: "PHP" },
      stock: start === null ? null : (this.stock.get(id) ?? start),
    });
    const products: ProductView[] = [
      {
        id: "p1",
        title: "Ube cheesecake (whole)",
        status: "active",
        imageUrl: null,
        url: null,
        variants: [v("v1", "Default Title", "1200.00", 6)],
      },
      {
        id: "p2",
        title: "Gift card",
        status: "active",
        imageUrl: null,
        url: null,
        variants: [v("v2", "Default Title", "500.00", null)],
      },
    ];
    return { products, nextCursor: null };
  }

  async listStockLocations(input: { accountId: string }) {
    void input.accountId;
    return [{ id: "loc1", name: "Café" }];
  }

  async setStock(input: { variantId: string; quantity: number }) {
    this.stock.set(input.variantId, input.quantity);
  }

  async listOrders(input: { accountId: string }) {
    void input.accountId;
    return {
      orders: [
        {
          id: "o1",
          number: "#1001",
          status: "awaiting_fulfillment",
          paymentStatus: "paid",
          total: { amount: "2400.00", currency: "PHP" },
          createdAt: "2026-11-14T09:00:00Z",
          items: "Ube cheesecake (whole) ×2",
          customerName: "Ana Cruz",
        },
      ],
      nextCursor: null,
    };
  }

  /** Blogs (T84a): one blog per site; articles kept per account and blog. */
  blogArticles = new Map<string, BlogArticleView[]>();
  private blogKeys = new Map<string, BlogArticleView>();

  async listBlogs(input: { accountId: string }) {
    void input.accountId;
    return [{ id: "1", title: "News", handle: "news" }];
  }

  async listBlogArticles(input: { accountId: string; blogId: string }) {
    return {
      articles: [...(this.blogArticles.get(`${input.accountId}:${input.blogId}`) ?? [])],
      nextCursor: null,
    };
  }

  async createBlogArticle(input: {
    accountId: string;
    blogId: string;
    body: Record<string, unknown>;
    idempotencyKey: string;
  }) {
    const seen = this.blogKeys.get(input.idempotencyKey);
    if (seen) return seen;
    const b = input.body;
    const date = typeof b.publishDate === "string" ? b.publishDate : null;
    const published = b.isPublished === true && !date;
    const article: BlogArticleView = {
      id: idFrom("mock_article", input.idempotencyKey),
      title: String(b.title ?? ""),
      url: published
        ? `https://example.test/blog/${String(b.title ?? "post")
            .toLowerCase()
            .replace(/\W+/g, "-")}`
        : null,
      isPublished: published,
      status: published ? "publish" : date ? "future" : "draft",
      date: date ?? (published ? new Date().toISOString() : null),
    };
    const key = `${input.accountId}:${input.blogId}`;
    this.blogArticles.set(key, [article, ...(this.blogArticles.get(key) ?? [])]);
    this.blogKeys.set(input.idempotencyKey, article);
    return article;
  }

  /** RCS (T83): requests wait in review; tests move them along by hand. */
  rcsAgents: (RcsAgentView & { profileId: string })[] = [];

  async listRcsAgents(input: { profileId: string }): Promise<RcsAgentView[]> {
    return this.rcsAgents
      .filter((a) => a.profileId === input.profileId)
      .map((a) => {
        const { profileId, ...rest } = a;
        void profileId;
        return structuredClone(rest);
      });
  }

  async requestRcsAgent(input: { body: Record<string, unknown>; idempotencyKey: string }) {
    const id = idFrom("mock_rcs", input.idempotencyKey);
    if (!this.rcsAgents.some((a) => a.id === id)) {
      const b = input.body;
      const brand = (b.brand as Record<string, unknown> | undefined) ?? null;
      const address = brand?.address as { country?: string } | undefined;
      this.rcsAgents.push({
        id,
        profileId: String(b.profileId),
        status: "requested",
        country: address?.country ?? "US",
        displayName: String(b.displayName ?? ""),
        useCase: String(b.useCase ?? ""),
        accountId: null,
        reviewNote: null,
        declineReason: null,
        launchSent: false,
        testDevices: [],
        filed: { brand, profile: (b.profile as Record<string, unknown> | undefined) ?? null },
      });
    }
    return { id, status: "requested" as const };
  }

  private rcsAgent(id: string, step: string) {
    const a = this.rcsAgents.find((x) => x.id === id);
    if (!a) {
      throw new SocialProviderError(`mock ${step} failed (404)`, {
        status: 404,
        ambiguous: false,
      });
    }
    return a;
  }

  async updateRcsAgent(input: { agentId: string; body: Record<string, unknown> }) {
    const a = this.rcsAgent(input.agentId, "updateRcsAgent");
    if (input.body.displayName) a.displayName = String(input.body.displayName);
    if (input.body.brand) a.filed.brand = input.body.brand as Record<string, unknown>;
    if (input.body.profile) a.filed.profile = input.body.profile as Record<string, unknown>;
    a.status = "requested";
    a.reviewNote = null;
  }

  async uploadRcsAsset(input: { file: Blob; kind: "logo" | "banner" }) {
    return { url: `https://media.example.test/rcs/${input.kind}-${input.file.size}.jpg` };
  }

  async addRcsTestDevice(input: { agentId: string; phoneNumber: string }) {
    const a = this.rcsAgent(input.agentId, "addRcsTestDevice");
    a.testDevices.push({
      id: idFrom("mock_rcsdev", input.agentId, input.phoneNumber),
      phoneNumber: input.phoneNumber,
      inviteStatus: "PENDING",
    });
  }

  async removeRcsTestDevice(input: { agentId: string; testDeviceId: string }) {
    const a = this.rcsAgent(input.agentId, "removeRcsTestDevice");
    a.testDevices = a.testDevices.filter((d) => d.id !== input.testDeviceId);
  }

  async requestRcsLaunch(input: { agentId: string; body: Record<string, unknown> }) {
    const a = this.rcsAgent(input.agentId, "requestRcsAgentLaunch");
    a.launchSent = true;
    if (a.status === "testing") a.status = "launch_review";
  }

  /** iMessage (T83c): instant numbers activate at once; others wait in "activating". */
  imessageSenders: (ImessageSenderView & { profileId: string; intent: string })[] = [];

  async listImessageSenders(input: { profileId: string }): Promise<ImessageSenderView[]> {
    return this.imessageSenders
      .filter((s) => s.profileId === input.profileId && s.status !== "canceled")
      .map((s) => {
        const { profileId, intent, ...rest } = s;
        void profileId;
        void intent;
        return { ...rest };
      });
  }

  async listImessageNumbers(input: { region: "US" | "GB" }) {
    return input.region === "US"
      ? [
          { id: "mock_imsg_num_1", phone: "+14155550170", location: "CA" },
          { id: "mock_imsg_num_2", phone: "+12125550171", location: "NY" },
        ]
      : [];
  }

  async orderImessageSender(input: {
    profileId: string;
    region: "US" | "GB";
    availableNumberId?: string;
    displayName: string;
    purchaseIntentId: string;
  }) {
    const existing = this.imessageSenders.find((s) => s.intent === input.purchaseIntentId);
    if (existing) return { kind: "ordered" as const, id: existing.id, status: existing.status };
    const picked = (await this.listImessageNumbers({ region: input.region })).find(
      (n) => n.id === input.availableNumberId,
    );
    const id = idFrom("mock_imsg", input.purchaseIntentId);
    this.imessageSenders.push({
      id,
      profileId: input.profileId,
      intent: input.purchaseIntentId,
      status: picked ? "active" : "activating",
      region: input.region,
      handle: picked?.phone ?? null,
      optInLink: picked ? `imessage://${picked.phone}?body=Hi` : null,
      priceCents: 20_000,
      displayName: input.displayName,
      failureReason: null,
      accountId: picked ? idFrom("mock_imsg_acct", id) : null,
    });
    return {
      kind: "ordered" as const,
      id,
      status: picked ? ("active" as const) : ("activating" as const),
    };
  }

  async updateImessageSender(input: { senderId: string; displayName: string }) {
    const s = this.imessageSenders.find((x) => x.id === input.senderId);
    if (!s) {
      throw new SocialProviderError("mock updateImessageSender failed (404)", {
        status: 404,
        ambiguous: false,
      });
    }
    s.displayName = input.displayName;
  }

  async cancelImessageSender(input: { senderId: string }) {
    const s = this.imessageSenders.find((x) => x.id === input.senderId);
    if (s) s.status = "canceled";
  }

  private voice = new Map<string, VoiceSettings>();

  async setVoice(input: { numberId: string; settings: Partial<VoiceSettings> }) {
    const current: VoiceSettings = this.voice.get(input.numberId) ?? {
      enabled: true,
      forwardTo: null,
      voicemailGreeting: null,
      businessHoursEnabled: false,
      businessHoursTimezone: null,
      businessHours: [],
    };
    const next = {
      ...current,
      ...input.settings,
      forwardTo:
        input.settings.forwardTo === undefined
          ? current.forwardTo
          : input.settings.forwardTo || null,
    };
    this.voice.set(input.numberId, next);
    return next;
  }

  async getCallRecordingUrl(input: { callId: string }) {
    void input.callId;
    return null;
  }

  /** Phone numbers (T82a): US local and toll-free at $3; a pretend ID country (GB) is left out. */
  private numbers = new Map<string, OwnedNumber[]>();

  async listPhoneCountries(): Promise<PhoneCountry[]> {
    const t = (numberType: PhoneNumberType, needsKyc = false) => ({
      numberType,
      monthlyCents: 300,
      needsKyc,
      callsAvailable: true,
      smsAvailable: true,
      inStock: true,
      instant: true,
    });
    return [
      { code: "US", types: [t("local"), t("toll_free")] },
      { code: "GB", types: [t("local", true)] },
    ];
  }

  async searchPhoneNumbers(input: { numberType: PhoneNumberType; areaCode?: string }) {
    const area = input.numberType === "toll_free" ? "800" : (input.areaCode || "415").slice(0, 3);
    return ["0142", "0177", "0190"].map((end) => ({
      phoneNumber: `+1${area}555${end}`,
      locality: input.numberType === "toll_free" ? null : "San Francisco",
      features: ["voice", "sms"],
    }));
  }

  async purchasePhoneNumber(input: {
    profileId: string;
    country: string;
    numberType: PhoneNumberType;
    phoneNumber: string;
    purchaseIntentId: string;
  }): Promise<PurchaseResult> {
    const id = idFrom("mock_number", input.purchaseIntentId);
    const list = (this.numbers.get(input.profileId) ?? []).filter((n) => n.id !== id);
    this.numbers.set(input.profileId, [
      ...list,
      {
        id,
        phoneNumber: input.phoneNumber,
        country: input.country,
        numberType: input.numberType,
        status: "active",
        monthlyCents: 300,
      },
    ]);
    return { kind: "bought", id, phoneNumber: input.phoneNumber, profileId: input.profileId };
  }

  async listOwnedNumbers(input: { profileId: string }) {
    return this.numbers.get(input.profileId) ?? [];
  }

  async releasePhoneNumber(input: { id: string }) {
    for (const [profile, list] of this.numbers) {
      this.numbers.set(
        profile,
        list.filter((n) => n.id !== input.id),
      );
    }
  }

  /** Calendar (T81d): a supplier delivery at 9 and a staff meeting at 2, every day. */
  private calendarAdds: CalendarEventSummary[] = [];

  async listCalendarEvents(input: { accountId: string; from: string; to: string }) {
    const day = input.from.slice(0, 10);
    const fixed: CalendarEventSummary[] = [
      {
        id: `mock_cal_${day}_1`,
        title: "Supplier delivery",
        start: `${day}T09:00:00+08:00`,
        end: `${day}T09:30:00+08:00`,
        allDay: false,
        busy: true,
      },
      {
        id: `mock_cal_${day}_2`,
        title: "Staff meeting",
        start: `${day}T14:00:00+08:00`,
        end: `${day}T15:00:00+08:00`,
        allDay: false,
        busy: true,
      },
    ];
    void input.accountId;
    return [...fixed, ...this.calendarAdds].filter((e) => e.start < input.to && e.end > input.from);
  }

  async createCalendarEvent(input: {
    accountId: string;
    title: string;
    start: string;
    end: string;
  }) {
    const id = idFrom("mock_cal", input.accountId, input.start, input.title);
    this.calendarAdds.push({
      id,
      title: input.title,
      start: input.start,
      end: input.end,
      allDay: false,
      busy: true,
    });
    return { id };
  }

  /** Steady sample pay-per-use for one profile (rule 14: no real Zernio in tests or demos). */
  /**
   * Staff connect trace: a sign-in link made a minute into the window, then (picked by the window,
   * so it stays the same on Refresh) Instagram/Facebook connected, a missing Facebook Page, or no
   * answer yet.
   */
  async listLogs(input: {
    type: ProviderLogType;
    profileId: string;
    platform?: string;
    from: string;
    to: string;
  }): Promise<ProviderLog[]> {
    const from = Date.parse(input.from);
    const to = Date.parse(input.to);
    if (!input.profileId || Number.isNaN(from) || Number.isNaN(to)) return [];
    const platform = input.platform ?? "instagram";
    const seed = createHash("sha256").update(`${input.profileId}:${input.from}`).digest();
    const base: ProviderLog = {
      type: "api_request",
      status: "success",
      statusCode: 200,
      action: null,
      eventType: null,
      errorMessage: null,
      errorCode: null,
      platform,
      accountId: null,
      successUsername: null,
      successAccountType: null,
      requestId: seed.toString("hex").slice(0, 24),
      method: "GET",
      path: `/api/v1/connect/${platform}`,
      operationId: "getConnectUrl",
      createdAt: new Date(from + 60_000).toISOString(),
    };
    const out: ProviderLog[] = [];
    if (input.type !== "connections" && from + 60_000 <= to) out.push(base);
    const pick = seed[0]! % 3;
    const at = from + 4 * 60_000;
    if (input.type !== "api_request" && pick < 2 && at <= to) {
      out.push({
        ...base,
        type: "connections",
        method: null,
        path: null,
        operationId: null,
        statusCode: null,
        createdAt: new Date(at).toISOString(),
        ...(pick === 0
          ? {
              status: "success",
              action: "account.connected",
              eventType: "connect_success",
              accountId: `mock_acc_${seed.toString("hex").slice(0, 8)}`,
              successUsername: "harbourbean",
              successAccountType: "business",
            }
          : {
              status: "failed",
              action: "account.connect_failed",
              eventType: "connect_failed",
              errorMessage: "No Facebook Pages found for this account",
              errorCode: "no_pages",
            }),
      });
    }
    return out.reverse();
  }

  async getUsageCost(input: { profileId: string }): Promise<Record<string, number>> {
    if (!input.profileId) return {};
    return { accounts: 6, xApi: 3.4, sms: 1.1, credits: -12, total: -1.5 };
  }

  async getIntegrationConnectUrl(input: { kind: string; profileId: string; redirectUrl: string }) {
    // The partner's sign-in "succeeds" at once: the connection shows on the profile.
    const id = idFrom(`mock_${input.kind}`, input.profileId, input.kind);
    const list = (this.integrations.get(input.profileId) ?? []).filter((i) => i.id !== id);
    this.integrations.set(input.profileId, [
      ...list,
      { id, platform: input.kind, name: `Your ${input.kind} account`, active: true },
    ]);
    const url = new URL(input.redirectUrl);
    url.searchParams.set("connected", input.kind);
    return { authUrl: url.toString() };
  }

  async getWechatIpWhitelist() {
    return ["203.0.113.10", "203.0.113.11"];
  }

  async connectWechat(input: { profileId: string; appId: string }) {
    const id = idFrom("mock_wechat", input.profileId, input.appId);
    const list = (this.integrations.get(input.profileId) ?? []).filter((i) => i.id !== id);
    this.integrations.set(input.profileId, [
      ...list,
      { id, platform: "wechat", name: "Your WeChat account", active: true },
    ]);
    return {
      accountId: id,
      name: "Your WeChat account",
      server: {
        url: `https://example.test/webhook/wechat/${id}`,
        token: "mockToken0123456789",
        encodingAESKey: "mockAesKey0123456789012345678901234567890123",
      },
    };
  }

  async getMailConnectUrl(input: { platform: string; redirectUrl: string }) {
    const url = new URL(input.redirectUrl);
    url.searchParams.set("connected", input.platform);
    return { authUrl: url.toString() };
  }

  async discoverEmail(input: { email: string }): Promise<EmailDiscovery> {
    const domain = input.email.split("@")[1] ?? "";
    if (domain === "gmail.com") {
      return {
        route: "google_oauth",
        providerName: "Gmail",
        passwordLabel: null,
        helpUrl: null,
        steps: [],
        preflight: [],
      };
    }
    if (domain === "proton.me") {
      return {
        route: "unsupported",
        providerName: "Proton Mail",
        passwordLabel: null,
        helpUrl: null,
        steps: [],
        preflight: [],
      };
    }
    return {
      route: "imap",
      providerName: "Zoho Mail",
      passwordLabel: "App password",
      helpUrl: "https://accounts.zoho.com/home#security/app_password",
      steps: ["Open Zoho's security settings.", "Create an app password named Waggle."],
      preflight: [{ text: "Turn on IMAP access in your Zoho Mail settings.", url: null }],
    };
  }

  async connectEmail(input: { profileId: string; email: string; password: string }) {
    if (input.password === "wrong") {
      throw new SocialProviderError("mock connectEmail failed (422)", {
        status: 422,
        code: "imap_auth_failed",
        ambiguous: false,
        info: {
          title: "Couldn't sign in to Zoho Mail",
          body: "Check the password is typed exactly.",
          helpUrl: null,
          steps: [],
        },
      });
    }
    const id = idFrom("mock_imap", input.profileId, input.email);
    const list = (this.integrations.get(input.profileId) ?? []).filter((i) => i.id !== id);
    this.integrations.set(input.profileId, [
      ...list,
      { id, platform: "imap", name: input.email, active: true },
    ]);
  }

  async connectLine(input: { profileId: string; channelId: string }) {
    const id = idFrom("mock_line", input.profileId, input.channelId);
    const list = (this.integrations.get(input.profileId) ?? []).filter((i) => i.id !== id);
    this.integrations.set(input.profileId, [
      ...list,
      { id, platform: "line", name: "Your LINE account", active: true },
    ]);
    return { accountId: id, name: "Your LINE account", webhookReady: true };
  }

  async connectWhatsAppWithKeys(input: { profileId: string; phoneNumberId: string }) {
    return {
      accountId: idFrom("mock_whatsapp", input.profileId, input.phoneNumberId),
      username: "+63 917 555 0100",
    };
  }

  /**
   * Ads (T79): each connection has one ad account (Meta in PHP; LinkedIn and Pinterest, T79b,
   * in USD). Connections are kept per profile and network.
   */
  private adConnections = new Map<string, AdConnection>();
  private adCampaigns = new Map<string, AdCampaignSummary & { connectionId: string }>();
  private adRules = new Map<string, AdRuleSummary & { connectionId: string }>();

  async connectMetaAds(input: { profileId: string; facebookAccountId: string }) {
    const id = idFrom("mock_metaads", input.profileId);
    this.adConnections.set(`${input.profileId}|metaads`, {
      id,
      platform: "metaads",
      name: "Meta ads",
      parentAccountId: input.facebookAccountId,
      active: true,
    });
    return { connectionId: id };
  }

  async connectSameTokenAds(input: {
    profileId: string;
    platform: "linkedin" | "pinterest";
    postingAccountId: string;
  }) {
    const platform = `${input.platform}ads`;
    const id = idFrom(`mock_${platform}`, input.profileId);
    this.adConnections.set(`${input.profileId}|${platform}`, {
      id,
      platform,
      name: input.platform === "linkedin" ? "LinkedIn ads" : "Pinterest ads",
      parentAccountId: input.postingAccountId,
      active: true,
    });
    return { connectionId: id };
  }

  /** T72: a placeholder picture, served by the app itself, so previews work offline. */
  async getMessageAttachmentUrl(_input: { index: number }) {
    void _input;
    return `${process.env.APP_URL ?? "http://localhost:3000"}/brands/instagram.png`;
  }

  /** T79c: any key of 10+ characters connects; "bad-key…" is refused like a wrong key. */
  async connectOpenAiAds(input: { profileId: string; apiKey: string }) {
    if (input.apiKey.startsWith("bad-key")) {
      throw new SocialProviderError("Zernio connectOpenAIAdsCredentials: 401", {
        ambiguous: false,
        status: 401,
      });
    }
    const id = idFrom("mock_openaiads", input.profileId);
    this.adConnections.set(`${input.profileId}|openaiads`, {
      id,
      platform: "openaiads",
      name: "Your ChatGPT ad account",
      parentAccountId: null,
      active: true,
    });
    return { connectionId: id, name: "Your ChatGPT ad account" };
  }

  async createAd(input: { body: Record<string, unknown> }) {
    const accountId = String(input.body.accountId ?? "");
    const id = idFrom(
      "mock_campaign",
      accountId,
      String(input.body.name),
      String(this.adCampaigns.size),
    );
    this.adCampaigns.set(id, {
      id,
      connectionId: accountId,
      platform: "openai",
      name: String(input.body.name ?? "Ad"),
      status: "pending_review",
      budget: {
        amount: Number(input.body.budgetAmount ?? 1),
        type: input.body.budgetType === "lifetime" ? "lifetime" : "daily",
      },
      currency: "USD",
      spend: 0,
      reach: 0,
      clicks: 0,
    });
    return { id, status: "pending_review" as const };
  }

  async setAdCampaignBudget(input: { campaignId: string; amount: number; type: "daily" }) {
    const c = this.adCampaigns.get(input.campaignId);
    if (c) c.budget = { amount: input.amount, type: input.type };
  }

  async listAdConnections(input: { profileId: string }): Promise<AdConnection[]> {
    return [...this.adConnections.entries()]
      .filter(([key]) => key.startsWith(`${input.profileId}|`))
      .map(([, c]) => c);
  }

  async listAdAccounts(input: { connectionId: string }): Promise<AdAccount[]> {
    if (input.connectionId.startsWith("mock_openaiads")) {
      return [
        {
          id: `acct_${input.connectionId.slice(-8)}`,
          name: "Your ChatGPT ad account",
          currency: "USD",
          minDailyBudget: null,
          billing: "unknown",
          usable: true,
        },
      ];
    }
    const meta = input.connectionId.startsWith("mock_metaads");
    return [
      {
        id: meta ? `act_${input.connectionId.slice(-8)}` : input.connectionId.slice(-9),
        name: "Your ad account",
        currency: meta ? "PHP" : "USD",
        minDailyBudget: meta ? 50 : null,
        billing: meta ? "ok" : "unknown",
        usable: true,
      },
    ];
  }

  async boostPost(input: { body: Record<string, unknown>; idempotencyKey: string }) {
    const id = idFrom("mock_campaign", input.idempotencyKey);
    const budget = input.body.budget as { amount: number; type: "daily" | "lifetime" } | undefined;
    // Meta boosts name the ads connection; LinkedIn and Pinterest name the posting account.
    const accountId = String(input.body.accountId ?? "");
    const conn = [...this.adConnections.values()].find(
      (c) => c.id === accountId || c.parentAccountId === accountId,
    );
    const platform =
      conn?.platform === "linkedinads"
        ? "linkedin"
        : conn?.platform === "pinterestads"
          ? "pinterest"
          : "facebook";
    this.adCampaigns.set(id, {
      id,
      connectionId: conn?.id ?? accountId,
      platform,
      name: String(input.body.name ?? "Boost"),
      status: "pending_review",
      budget: budget ?? null,
      currency: platform === "facebook" ? "PHP" : "USD",
      spend: 0,
      reach: 0,
      clicks: 0,
    });
    return { id, status: "pending_review" as const };
  }

  async listAdCampaigns(input: { connectionId: string }): Promise<AdCampaignSummary[]> {
    return [...this.adCampaigns.values()]
      .filter((c) => c.connectionId === input.connectionId)
      .map((c) => {
        const { connectionId, ...rest } = c;
        void connectionId;
        return rest;
      });
  }

  async setAdCampaignStatus(input: { campaignId: string; status: "active" | "paused" }) {
    const c = this.adCampaigns.get(input.campaignId);
    if (c) c.status = input.status;
  }

  async listAdRules(input: { connectionId: string }): Promise<AdRuleSummary[]> {
    return [...this.adRules.values()]
      .filter((r) => r.connectionId === input.connectionId)
      .map((r) => {
        const { connectionId, ...rest } = r;
        void connectionId;
        return rest;
      });
  }

  async createAdRule(input: { body: Record<string, unknown> }) {
    const id = idFrom("mock_rule", String(input.body.name), String(this.adRules.size));
    this.adRules.set(id, {
      id,
      connectionId: String(input.body.accountId ?? ""),
      name: String(input.body.name ?? "Rule"),
      adAccountId: String(input.body.adAccountId ?? ""),
      enabled: input.body.enabled === true,
    });
    return { id };
  }

  async setAdRuleEnabled(input: { id: string; enabled: boolean }) {
    const r = this.adRules.get(input.id);
    if (r) r.enabled = input.enabled;
  }

  async deleteAdRule(input: { id: string }) {
    this.adRules.delete(input.id);
  }

  /** Lead forms and their leads (T78c); one demo lead per new form. */
  private leadForms = new Map<string, LeadForm & { accountId: string }>();
  private adLeads = new Map<string, AdLead & { accountId: string }>();

  async listLeadForms(input: { accountId: string }): Promise<LeadForm[]> {
    return [...this.leadForms.values()]
      .filter((f) => f.accountId === input.accountId)
      .map((f) => ({ id: f.id, name: f.name, status: f.status }));
  }

  async createLeadForm(input: { body: Record<string, unknown> }) {
    const accountId = String(input.body.accountId ?? "");
    const name = String(input.body.name ?? "Lead form");
    const id = idFrom("mock_form", accountId, name, String(this.leadForms.size));
    this.leadForms.set(id, { id, name, status: "active", accountId });
    const leadId = idFrom("mock_lead", id);
    this.adLeads.set(leadId, {
      id: leadId,
      accountId,
      formName: name,
      createdAt: new Date().toISOString(),
      fields: {
        full_name: "Maria Santos",
        email: "maria@example.com",
        phone_number: "+639175550142",
      },
      consents: [{ checkboxKey: "waggle_messages", isChecked: true }],
      status: "new",
      contactId: null,
    });
    return { id };
  }

  async listAdLeads(input: { accountIds: string[]; status?: AdLeadStatus }): Promise<AdLead[]> {
    return [...this.adLeads.values()]
      .filter(
        (l) =>
          input.accountIds.includes(l.accountId) && (!input.status || l.status === input.status),
      )
      .map((l) => {
        const { accountId, ...rest } = l;
        void accountId;
        return rest;
      });
  }

  async updateAdLeadStatus(input: { id: string; status: AdLeadStatus }) {
    const l = this.adLeads.get(input.id);
    if (l) l.status = input.status;
  }

  /** Broadcasts (T78b), kept in memory per profile. */
  private broadcasts = new Map<string, Broadcast & { profileId: string; tag: string | null }>();

  async listBroadcasts(input: { profileId: string }): Promise<Broadcast[]> {
    return [...this.broadcasts.values()]
      .filter((b) => b.profileId === input.profileId)
      .reverse()
      .map((b) => {
        const { profileId, tag, ...rest } = b;
        void profileId;
        void tag;
        return rest;
      });
  }

  async createWhatsAppBroadcast(input: {
    profileId: string;
    name: string;
    template: { name: string };
    tag: string | null;
  }) {
    const id = idFrom("mock_bc", input.profileId, input.name, String(this.broadcasts.size));
    const recipients = [...this.contacts.values()].filter(
      (c) =>
        c.profileId === input.profileId &&
        c.subscribed &&
        (!input.tag || c.tags.includes(input.tag)),
    ).length;
    this.broadcasts.set(id, {
      id,
      profileId: input.profileId,
      tag: input.tag,
      name: input.name,
      platform: "whatsapp",
      status: "draft",
      preview: input.template.name,
      scheduledAt: null,
      completedAt: null,
      recipients,
      sent: 0,
      delivered: 0,
      read: 0,
      failed: 0,
    });
    return { id, recipients };
  }

  async startBroadcast(input: { id: string; at: string | null }) {
    const b = this.broadcasts.get(input.id);
    if (!b) return;
    if (input.at) Object.assign(b, { status: "scheduled", scheduledAt: input.at });
    else
      Object.assign(b, {
        status: "completed",
        completedAt: new Date().toISOString(),
        sent: b.recipients,
        delivered: b.recipients,
      });
  }

  async cancelBroadcast(input: { id: string }) {
    const b = this.broadcasts.get(input.id);
    if (b) b.status = "cancelled";
  }

  /** Contacts (T78a), kept in memory per profile. */
  private contacts = new Map<string, Contact & { profileId: string }>();
  private demoSeeded = new Set<string>();

  /**
   * A demo business (`pnpm demo:seed`, profile ids starting `demo_profile_`) starts with the
   * people from its Inbox, so the Contacts page has something to show locally.
   */
  private seedDemoContacts(profileId: string) {
    if (!profileId.startsWith(DEMO_PROFILE_PREFIX) || this.demoSeeded.has(profileId)) return;
    this.demoSeeded.add(profileId);
    DEMO_CONTACTS.forEach((c, i) => {
      const id = `${profileId}_contact_${i + 1}`;
      this.contacts.set(id, {
        ...c,
        id,
        profileId,
        email: null,
        lastMessageAt: new Date(Date.now() - (i + 1) * 5 * 3_600_000).toISOString(),
      });
    });
  }

  async listContacts(input: {
    profileId: string;
    search?: string;
    tag?: string;
    subscribed?: boolean;
    skip?: number;
  }) {
    this.seedDemoContacts(input.profileId);
    const all = [...this.contacts.values()]
      .filter((c) => c.profileId === input.profileId)
      .filter((c) => !input.tag || c.tags.includes(input.tag))
      .filter((c) => input.subscribed === undefined || c.subscribed === input.subscribed)
      .filter((c) => !input.search || c.name.toLowerCase().includes(input.search.toLowerCase()))
      .reverse();
    const page = all.slice(input.skip ?? 0, (input.skip ?? 0) + 50).map((c) => {
      const { profileId, ...rest } = c;
      void profileId;
      return rest;
    });
    return { contacts: page, total: all.length };
  }

  async createContact(input: {
    profileId: string;
    name: string;
    email?: string;
    tags: string[];
    subscribed: boolean;
    channel?: { accountId: string; platform: string; identifier: string };
  }) {
    const id = idFrom("mock_contact", input.profileId, input.name, String(this.contacts.size));
    this.contacts.set(id, {
      id,
      profileId: input.profileId,
      name: input.name,
      email: input.email ?? null,
      tags: input.tags,
      subscribed: input.subscribed,
      platform: input.channel?.platform ?? null,
      identifier: input.channel?.identifier ?? null,
      lastMessageAt: null,
    });
    return { id };
  }

  async importContacts(input: {
    profileId: string;
    accountId?: string;
    rows: { name: string; identifier?: string; email?: string; tags: string[] }[];
  }) {
    for (const r of input.rows) {
      // Like Zernio: the bulk import takes no isSubscribed, and a new contact starts subscribed.
      await this.createContact({
        profileId: input.profileId,
        name: r.name,
        email: r.email,
        tags: r.tags,
        subscribed: true,
        ...(input.accountId && r.identifier
          ? {
              channel: {
                accountId: input.accountId,
                platform: "whatsapp",
                identifier: r.identifier,
              },
            }
          : {}),
      });
    }
    return { created: input.rows.length, skipped: 0, errors: 0 };
  }

  async updateContact(input: { id: string; tags?: string[]; subscribed?: boolean }) {
    const c = this.contacts.get(input.id);
    if (!c) return;
    if (input.tags) c.tags = input.tags;
    if (input.subscribed !== undefined) c.subscribed = input.subscribed;
  }

  /** Sequences (T77c), kept in memory per profile. */
  private sequences = new Map<string, Sequence & { profileId: string }>();

  async listSequences(input: { profileId: string }): Promise<Sequence[]> {
    return [...this.sequences.values()]
      .filter((s) => s.profileId === input.profileId)
      .map((s) => {
        const { profileId, ...rest } = s;
        void profileId;
        return rest;
      });
  }

  async createSequence(input: {
    profileId: string;
    accountId: string;
    platform: string;
    name: string;
    steps: SequenceStep[];
  }) {
    const id = idFrom("mock_seq", input.profileId, input.name, String(this.sequences.size));
    this.sequences.set(id, {
      id,
      profileId: input.profileId,
      name: input.name,
      platform: input.platform,
      accountId: input.accountId,
      status: "draft",
      steps: input.steps.length,
      preview: input.steps[0]?.message?.text ?? input.steps[0]?.template?.name ?? "",
      enrolled: 0,
      completed: 0,
      exited: 0,
    });
    return { id };
  }

  async setSequenceActive(input: { id: string; active: boolean }) {
    const s = this.sequences.get(input.id);
    if (s) s.status = input.active ? "active" : "paused";
  }

  async deleteSequence(input: { id: string }) {
    this.sequences.delete(input.id);
  }

  async enrollInSequence(input: { id: string; contactIds: string[] }) {
    const s = this.sequences.get(input.id);
    if (s) s.enrolled += input.contactIds.length;
    return { enrolled: input.contactIds.length, failed: 0 };
  }

  /** The demo has no contacts yet (T78): three for any tag. */
  async listContactIdsByTag(input: { tag: string }) {
    return [1, 2, 3].map((n) => idFrom("mock_contact", input.tag, String(n)));
  }

  /** Chat flows (T77b), kept in memory per profile. */
  private flows = new Map<string, ChatFlow & { profileId: string; graph: WorkflowGraph }>();

  async listWorkflows(input: { profileId: string }): Promise<ChatFlow[]> {
    return [...this.flows.values()]
      .filter((f) => f.profileId === input.profileId)
      .map((f) => ({
        id: f.id,
        name: f.name,
        description: f.description,
        platform: f.platform,
        status: f.status,
        started: f.started,
        completed: f.completed,
      }));
  }

  async createWorkflow(input: {
    profileId: string;
    accountId: string;
    platform: string;
    name: string;
    description?: string;
    graph: WorkflowGraph;
  }) {
    const id = idFrom("mock_wf", input.profileId, input.name, String(this.flows.size));
    this.flows.set(id, {
      id,
      profileId: input.profileId,
      name: input.name,
      description: input.description ?? "",
      platform: input.platform,
      status: "draft",
      started: 0,
      completed: 0,
      graph: input.graph,
    });
    return { id };
  }

  async setWorkflowActive(input: { id: string; active: boolean }) {
    const f = this.flows.get(input.id);
    if (f) f.status = input.active ? "active" : "paused";
  }

  async deleteWorkflow(input: { id: string }) {
    this.flows.delete(input.id);
  }

  /** Comment-to-DM automations (T77a), kept in memory per profile. */
  private automations = new Map<string, CommentAutomation & { profileId: string }>();

  async listCommentAutomations(input: { profileId: string }) {
    return [...this.automations.values()]
      .filter((a) => a.profileId === input.profileId)
      .map((a): CommentAutomation => {
        const { profileId, ...rest } = a;
        void profileId;
        return rest;
      });
  }

  async createCommentAutomation(input: {
    profileId: string;
    automation: CommentAutomationInput;
    isActive: boolean;
  }) {
    const id = idFrom(
      "mock_ca",
      input.profileId,
      input.automation.name,
      String(this.automations.size),
    );
    this.automations.set(id, {
      id,
      profileId: input.profileId,
      // Mock account ids carry their platform ("mock_facebook_…"); anything else is Instagram.
      platform:
        ["facebook", "tiktok", "threads", "linkedin", "youtube"].find((p) =>
          input.automation.accountId.includes(p),
        ) ?? "instagram",
      trigger: input.automation.trigger ?? "comment",
      platformPostId: input.automation.platformPostId ?? null,
      postTitle: input.automation.postTitle ?? null,
      dmMessage: input.automation.dmMessage ?? null,
      button: input.automation.button ?? null,
      commentReply: input.automation.commentReply ?? null,
      dmMedia: input.automation.dmMedia ?? null,
      name: input.automation.name,
      accountId: input.automation.accountId,
      keywords: input.automation.keywords,
      matchMode: input.automation.matchMode,
      once: input.automation.once,
      isActive: input.isActive,
      stats: { triggered: 0, dmsSent: 0, dmsFailed: 0, linkClicks: 0 },
    });
    return { id };
  }

  async updateCommentAutomation(input: {
    id: string;
    automation?: CommentAutomationInput;
    isActive?: boolean;
  }) {
    const a = this.automations.get(input.id);
    if (!a)
      throw new SocialProviderError("Zernio updateCommentAutomation failed (404)", {
        status: 404,
        ambiguous: false,
      });
    if (input.automation) {
      // Like Zernio's update: what fires it and its post stay as created.
      const { trigger, platformPostId, postTitle, dmMedia, ...rest } = input.automation;
      void trigger;
      void platformPostId;
      void postTitle;
      Object.assign(a, {
        ...rest,
        dmMessage: input.automation.dmMessage ?? null,
        button: input.automation.button ?? null,
        commentReply: input.automation.commentReply ?? null,
        // Like Zernio's update: left out, the photo stays; null takes it off.
        ...(dmMedia !== undefined ? { dmMedia } : {}),
      });
    }
    if (input.isActive !== undefined) a.isActive = input.isActive;
  }

  async deleteCommentAutomation(input: { id: string }) {
    this.automations.delete(input.id);
  }

  /**
   * The dry run (Zernio `POST /v1/automations/{id}/test`), in memory: the words as Waggle explains
   * them, a story-mention automation never fires on a comment, and a paused one answers
   * `wouldRun: false` with reason "paused" (as Zernio's docs say). Nothing is sent.
   */
  async testCommentAutomation(input: {
    id: string;
    text: string;
    platformPostId?: string;
  }): Promise<AutomationTestDecision> {
    const a = this.automations.get(input.id);
    if (!a)
      throw new SocialProviderError("Zernio testCommentAutomation failed (404)", {
        status: 404,
        ambiguous: false,
      });
    if (a.trigger !== "comment") {
      return { wouldRun: false, reason: "trigger_miss", matched: [], steps: 0 };
    }
    if (a.platformPostId && input.platformPostId !== a.platformPostId) {
      return { wouldRun: false, reason: "other_post", matched: [], steps: 0 };
    }
    const word = matchedKeyword(input.text, a.keywords, a.matchMode);
    if (word === null) return { wouldRun: false, reason: "keyword_miss", matched: [], steps: 0 };
    const matched = word ? [word] : [];
    const steps = (a.dmMessage ? 1 : 0) + (a.commentReply ? 1 : 0);
    return a.isActive
      ? { wouldRun: true, reason: null, matched, steps }
      : { wouldRun: false, reason: "paused", matched, steps };
  }

  /** No comments reach the mock, so nothing has been answered yet. */
  async listCommentAutomationLogs(): Promise<{
    entries: CommentAutomationLogEntry[];
    misses: number;
    hasMore: boolean;
  }> {
    return { entries: [], misses: 0, hasMore: false };
  }

  /** Posting times per profile (T75); the mock works out the next slots in UTC. */
  private queues = new Map<
    string,
    { timezone: string; slots: { dayOfWeek: number; time: string }[] }
  >();

  async getQueue(input: { profileId: string }): Promise<PostingQueue | null> {
    const q = this.queues.get(input.profileId);
    return q ? { ...q, nextSlots: mockNextSlots(q.slots, new Date()) } : null;
  }

  async saveQueue(input: {
    profileId: string;
    timezone: string;
    slots: { dayOfWeek: number; time: string }[];
  }): Promise<PostingQueue> {
    this.queues.set(input.profileId, { timezone: input.timezone, slots: input.slots });
    return {
      timezone: input.timezone,
      slots: input.slots,
      nextSlots: mockNextSlots(input.slots, new Date()),
    };
  }

  /** Templates per WhatsApp account; two approved ones to start with (local demos). */
  private waTemplates = new Map<string, WhatsAppTemplate[]>();

  async listWhatsAppTemplates(input: { accountId: string }) {
    if (!this.waTemplates.has(input.accountId)) {
      this.waTemplates.set(input.accountId, [
        {
          id: idFrom("wat", input.accountId, "follow_up"),
          name: "follow_up",
          language: "en",
          status: "APPROVED",
          category: "UTILITY",
          body: "Hi {{1}}, thanks for your message! We're open again today. Reply here and we'll help you right away.",
          variables: 1,
        },
        {
          id: idFrom("wat", input.accountId, "weekend_promo"),
          name: "weekend_promo",
          language: "en",
          status: "PENDING",
          category: "MARKETING",
          body: "This weekend only: 2-for-1 pastries before 10 AM.",
          variables: 0,
        },
      ]);
    }
    return this.waTemplates.get(input.accountId)!;
  }

  async createWhatsAppTemplate(input: {
    accountId: string;
    name: string;
    category: "UTILITY" | "MARKETING";
    language: string;
    body: string;
    examples: string[];
  }) {
    const list = await this.listWhatsAppTemplates(input);
    if (list.some((t) => t.name === input.name && t.language === input.language)) {
      throw new SocialProviderError("Zernio createWhatsAppTemplate failed (400)", {
        status: 400,
        ambiguous: false,
      });
    }
    const id = idFrom("wat", input.accountId, input.name);
    list.push({
      id,
      name: input.name,
      language: input.language,
      status: "PENDING",
      category: input.category,
      body: input.body,
      variables: input.examples.length,
    });
    return { id, status: "PENDING" };
  }

  /** Four boards for every Pinterest account (local demos). */
  async listPinterestBoards(input: { accountId: string }) {
    return ["Coffee menu", "Cakes and pastries", "Our café", "Events"].map((name) => ({
      id: idFrom("board", input.accountId, name),
      name,
    }));
  }

  /** The browser PUTs to our own mock route, which stores the file like uploadMedia does. */
  async presignMedia(input: { filename: string; contentType: string; size: number }) {
    const ext = MEDIA_EXT[input.contentType] ?? "bin";
    const hash = idFrom("m", input.filename, String(input.size), String(Date.now())).slice(2);
    const name = `${hash}.${ext}`;
    const url = `${this.appUrl}/api/mock-media/${name}`;
    return { uploadUrl: url, publicUrl: url };
  }

  async uploadMedia(input: { filename: string; contentType: string; bytes: Uint8Array }) {
    const ext = MEDIA_EXT[input.contentType] ?? "bin";
    const name = `${createHash("sha256").update(input.bytes).digest("hex").slice(0, 24)}.${ext}`;
    await mkdir(MOCK_MEDIA_DIR, { recursive: true });
    await writeFile(join(MOCK_MEDIA_DIR, name), input.bytes);
    return { publicUrl: `${this.appUrl}/api/mock-media/${name}` };
  }

  /** Steady demo numbers for Google Business Profile (T76). */
  // ---------- Google listing edits (T88): an in-memory listing per account ----------
  readonly googleListings = new Map<
    string,
    {
      listing: GoogleListing;
      photos: ListingPhoto[];
      attributes: ListingAttribute[];
      links: BookLink[];
    }
  >();

  private googleOf(accountId: string) {
    let g = this.googleListings.get(accountId);
    if (!g) {
      g = {
        listing: {
          name: "Harbour Bean Café",
          verified: true,
          mapsUrl: "https://maps.google.com/?cid=1",
          reviewUrl: "https://g.page/r/mock/review",
          category: { id: "categories/gcid:cafe", label: "Cafe" },
          hours: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"].map((day) => ({
            day: day as HoursPeriod["day"],
            open: "08:00",
            close: "17:00",
          })),
          specialHours: [],
          services: [
            {
              kind: "free",
              category: "categories/gcid:cafe",
              name: "Catering",
              description: null,
              price: null,
            },
          ],
        },
        photos: [],
        attributes: [
          {
            id: "has_wheelchair_accessible_entrance",
            label: "Wheelchair accessible entrance",
            group: "Accessibility",
            value: null,
          },
          {
            id: "has_onsite_services",
            label: "Onsite services",
            group: "Service options",
            value: true,
          },
          {
            id: "has_online_appointments",
            label: "Online appointments",
            group: "Service options",
            value: null,
          },
        ],
        links: [],
      };
      this.googleListings.set(accountId, g);
    }
    return g;
  }

  async getGoogleListing(input: { accountId: string }) {
    return structuredClone(this.googleOf(input.accountId).listing);
  }

  async updateGoogleHours(input: {
    accountId: string;
    hours?: HoursPeriod[];
    specialHours?: SpecialDay[];
  }) {
    const g = this.googleOf(input.accountId);
    if (input.hours) g.listing.hours = structuredClone(input.hours);
    if (input.specialHours) g.listing.specialHours = structuredClone(input.specialHours);
  }

  async replaceGoogleServices(input: { accountId: string; services: ListingService[] }) {
    this.googleOf(input.accountId).listing.services = structuredClone(input.services);
    return structuredClone(input.services);
  }

  async listGooglePhotos(input: { accountId: string }) {
    return structuredClone(this.googleOf(input.accountId).photos);
  }

  async addGooglePhoto(input: {
    accountId: string;
    url: string;
    category: PhotoCategory;
    description?: string | null;
  }) {
    const g = this.googleOf(input.accountId);
    const id = idFrom("mock_media", `${input.accountId}:${input.url}:${g.photos.length}`);
    g.photos.push({
      id,
      url: input.url,
      thumbnailUrl: input.url,
      category: input.category,
      description: input.description ?? null,
      createdAt: new Date().toISOString(),
    });
    return { id };
  }

  async deleteGooglePhoto(input: { accountId: string; photoId: string }) {
    const g = this.googleOf(input.accountId);
    g.photos = g.photos.filter((p) => p.id !== input.photoId);
  }

  async getGoogleAttributes(input: { accountId: string }) {
    return structuredClone(this.googleOf(input.accountId).attributes);
  }

  async updateGoogleAttributes(input: {
    accountId: string;
    values: { id: string; value: boolean }[];
  }) {
    const g = this.googleOf(input.accountId);
    for (const v of input.values) {
      const a = g.attributes.find((x) => x.id === v.id);
      if (a) a.value = v.value;
    }
  }

  async listGoogleBookLinks(input: { accountId: string }) {
    return structuredClone(this.googleOf(input.accountId).links);
  }

  async setGoogleBookLink(input: {
    accountId: string;
    url: string;
    type: BookType;
    name?: string;
  }) {
    const g = this.googleOf(input.accountId);
    const name = input.name ?? `locations/mock/placeActionLinks/${g.links.length + 1}`;
    const link = { name, url: input.url, type: input.type };
    g.links = [...g.links.filter((l) => l.name !== name), link];
    return link;
  }

  async deleteGoogleBookLink(input: { accountId: string; name: string }) {
    const g = this.googleOf(input.accountId);
    g.links = g.links.filter((l) => l.name !== input.name);
  }

  async getGoogleBusinessPerformance(input: {
    accountId: string;
    fromDate: string;
    toDate: string;
  }) {
    const days = Math.max(
      1,
      Math.round((Date.parse(input.toDate) - Date.parse(input.fromDate)) / 86_400_000),
    );
    return {
      BUSINESS_IMPRESSIONS_MOBILE_MAPS: 14 * days,
      BUSINESS_IMPRESSIONS_MOBILE_SEARCH: 9 * days,
      BUSINESS_IMPRESSIONS_DESKTOP_SEARCH: 4 * days,
      CALL_CLICKS: Math.round(days / 2),
      BUSINESS_DIRECTION_REQUESTS: days,
      WEBSITE_CLICKS: Math.round(days * 0.7),
    };
  }

  /** Retries record their post ids; the post goes back to publishing (mock-settle finishes it). */
  readonly retried: string[] = [];

  async retryPost(input: {
    postId: string;
    idempotencyKey: string;
  }): Promise<{ status: ProviderPostStatus; results: PostPlatformResult[] }> {
    this.retried.push(input.postId);
    const post = this.posts.get(input.postId);
    if (post) post.status = "publishing";
    return {
      status: "publishing",
      results: (post?.targets ?? []).map((t) => ({
        platform: t.platform,
        accountId: t.accountId,
        status: "pending",
        url: null,
        error: null,
        errorCategory: null,
      })),
    };
  }

  /** Updates of planned posts (Posts Round 3), in order. */
  readonly updated: UpdatePostInput[] = [];

  async updatePost(
    input: UpdatePostInput,
  ): Promise<{ status: ProviderPostStatus; scheduledFor: string | null }> {
    this.updated.push(input);
    const post = this.posts.get(input.postId);
    if (post) {
      if (input.content !== undefined) post.content = input.content;
      if (input.media) post.media = input.media;
      if (input.targets) post.targets = input.targets;
      if (input.extras) post.extras = input.extras;
      if (input.publishAt) post.publishAt = input.publishAt;
    }
    const at = input.publishAt ?? post?.publishAt ?? null;
    return { status: "scheduled", scheduledFor: at ? at.toISOString() : null };
  }

  /** Text fixes on live posts (Posts Round 3), in order. */
  readonly edited: { postId: string; platform: string; accountId?: string; content: string }[] = [];

  async editPublishedPost(input: {
    postId: string;
    platform: string;
    accountId?: string;
    content: string;
  }): Promise<{ url: string | null }> {
    this.edited.push({ ...input });
    return { url: null };
  }

  async deletePost(input: { postId: string }) {
    const post = this.posts.get(input.postId);
    if (post) post.status = "deleted";
  }

  /** Records which platforms a post was removed from (T75c). */
  readonly unpublished: { postId: string; platform: string; accountId?: string }[] = [];

  async unpublishPost(input: { postId: string; platform: string; accountId?: string }) {
    this.unpublished.push({
      postId: input.postId,
      platform: input.platform,
      accountId: input.accountId,
    });
  }

  async replyToComment(input: {
    accountId: string;
    postId: string;
    commentId: string;
    message: string;
    idempotencyKey: string;
  }) {
    const providerReplyId = this.record("comment", input.accountId, input.commentId, input);
    return { providerReplyId };
  }

  /** Comment ids currently hidden (T40), keyed `accountId|commentId`. */
  readonly hidden = new Set<string>();

  async hideComment(input: { accountId: string; postId: string; commentId: string }) {
    this.hidden.add(`${input.accountId}|${input.commentId}`);
  }

  async unhideComment(input: { accountId: string; postId: string; commentId: string }) {
    this.hidden.delete(`${input.accountId}|${input.commentId}`);
  }

  /** Like Meta: one private reply per comment; a second is refused as consumed. */
  async sendPrivateReply(input: {
    accountId: string;
    postId: string;
    commentId: string;
    message: string;
  }) {
    const done = this.sends.find(
      (x) =>
        x.kind === "private_reply" &&
        x.accountId === input.accountId &&
        x.targetId === input.commentId,
    );
    if (done) {
      throw new SocialProviderError("Zernio sendPrivateReply failed (400)", {
        status: 400,
        code: "PRIVATE_REPLY_CONSUMED",
        ambiguous: false,
        privateReplyConsumed: true,
      });
    }
    const providerMessageId = this.record("private_reply", input.accountId, input.commentId, {
      ...input,
      idempotencyKey: `private:${input.commentId}`,
    });
    return { providerMessageId };
  }

  /** Reviews a test put on a Page (keyed by Zernio account id), newest first. */
  // Analytics (T48): steady sample numbers; `analyticsCalls` lets tests count the reads.
  analyticsCalls = 0;
  async getAnalyticsDashboard(input: {
    profileId: string;
    fromDate: string;
    toDate: string;
    platform?: SocialPlatform;
  }) {
    this.analyticsCalls++;
    return mockDashboard(input);
  }
  async listPostAnalytics(input: {
    profileId: string;
    fromDate: string;
    toDate: string;
    page: number;
  }) {
    this.analyticsCalls++;
    const all = mockPosts(input.profileId, input.fromDate, input.toDate);
    const pages = Math.max(1, Math.ceil(all.length / 50));
    return { posts: all.slice((input.page - 1) * 50, input.page * 50), pages };
  }
  async getFollowerStats(input: { profileId: string; fromDate: string; toDate: string }) {
    this.analyticsCalls++;
    return mockFollowerSeries(input.fromDate, input.toDate);
  }
  async getBestTimeToPost() {
    this.analyticsCalls++;
    return MOCK_BEST_TIMES;
  }
  async getDemographics(input: { accountId: string; platform: SocialPlatform }) {
    this.analyticsCalls++;
    return mockDemographics(input.platform);
  }
  async getOnlineFollowers() {
    this.analyticsCalls++;
    return mockOnlineFollowers();
  }
  async getPostTimeline(input: { postId: string }) {
    this.analyticsCalls++;
    return mockTimeline(input.postId);
  }

  /** Found facts (decision 7): a test or the demo sets an account's profile. */
  readonly businessProfiles = new Map<string, BusinessProfile>();
  businessProfileCalls = 0;

  async getBusinessProfile(input: { accountId: string }): Promise<BusinessProfile | null> {
    this.businessProfileCalls++;
    return this.businessProfiles.get(input.accountId) ?? null;
  }

  /** Setup item G: a test sets an account's category; otherwise a plausible café. */
  readonly accountCategories = new Map<string, AccountCategory>();
  accountCategoryCalls = 0;

  async getAccountCategory(input: {
    accountId: string;
    platform: string;
  }): Promise<AccountCategory> {
    this.accountCategoryCalls++;
    const set = this.accountCategories.get(input.accountId);
    if (set) return set;
    if (input.platform === "facebook" || input.platform === "googlebusiness") {
      return {
        ...EMPTY_ACCOUNT_CATEGORY,
        name: "Harbour Bean Café",
        category: "Coffee Shop",
        description: "Small-batch coffee and fresh pastries, baked every morning.",
      };
    }
    if (input.platform === "instagram") {
      return {
        ...EMPTY_ACCOUNT_CATEGORY,
        bio: "Neighbourhood café ☕ Fresh pastries daily. Open 7am–4pm.",
        website: "https://example.com",
      };
    }
    return EMPTY_ACCOUNT_CATEGORY;
  }

  /** Every platform (11 Dec): a test sets an account's profile; otherwise the empty one. */
  readonly accountProfiles = new Map<string, AccountProfile>();
  accountProfileCalls = 0;

  async getAccountProfile(input: { accountId: string; platform: string }): Promise<AccountProfile> {
    this.accountProfileCalls++;
    return this.accountProfiles.get(input.accountId) ?? EMPTY_ACCOUNT_PROFILE;
  }

  readonly reviews = new Map<string, ProviderReview[]>();

  async listReviews(input: { accountId: string }): Promise<ProviderReview[]> {
    const replied = new Set(this.sends.filter((x) => x.kind === "review").map((x) => x.targetId));
    return (this.reviews.get(input.accountId) ?? []).map((r) => ({
      ...r,
      hasReply: r.hasReply || replied.has(r.id),
    }));
  }

  async replyToReview(input: {
    accountId: string;
    reviewId: string;
    message: string;
    idempotencyKey: string;
  }) {
    const providerReplyId = this.record("review", input.accountId, input.reviewId, input);
    return { providerReplyId };
  }

  async sendDm(input: {
    accountId: string;
    conversationId: string;
    message: string;
    idempotencyKey: string;
  }) {
    const providerMessageId = this.record("dm", input.accountId, input.conversationId, input);
    return { providerMessageId };
  }

  async listConversationMessages(input: {
    conversationId: string;
    accountId: string;
  }): Promise<ProviderMessage[]> {
    const sent: ProviderMessage[] = this.sends
      .filter((s) => s.kind === "dm" && s.targetId === input.conversationId)
      .reverse()
      .map((s) => ({
        id: s.providerId,
        direction: "outgoing",
        text: s.message,
        createdAt: new Date().toISOString(),
      }));
    const seeded = this.catchUpConversations.find((c) => c.id === input.conversationId);
    return [
      ...sent,
      ...[...(seeded?.messages ?? [])].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    ];
  }

  /**
   * First-connect catch-up: what the account "already had" (tests and the local demo seed it).
   * Empty by default, so a mock connect pulls nothing.
   */
  catchUpPosts: { postId: string; caption?: string | null; comments: ProviderComment[] }[] = [];
  catchUpConversations: (ProviderConversation & { messages: ProviderMessage[] })[] = [];
  /** First connect: the account's messages can't be read (Zernio's failedAccounts). */
  catchUpDmAccessMissing = false;

  /** Quiet accounts: the account's own posts, newest first (tests and the demo seed them). */
  accountPosts: AccountPost[] = [];
  /** Quiet accounts: listing the account's posts fails (the read must go on). */
  accountPostsFail = false;

  async listAccountPosts(input: {
    cursor?: string | null;
    limit?: number;
  }): Promise<{ posts: AccountPost[]; nextCursor: string | null }> {
    if (this.accountPostsFail) {
      throw new SocialProviderError("mock listAccountPosts failed", {
        status: 500,
        ambiguous: true,
      });
    }
    const start = Number(input.cursor ?? 0);
    const size = Math.min(100, input.limit ?? 25);
    const next = start + size < this.accountPosts.length ? String(start + size) : null;
    return { posts: this.accountPosts.slice(start, start + size), nextCursor: next };
  }

  async listCommentedPostsPage(input: { cursor?: string | null; limit?: number }): Promise<{
    postIds: string[];
    posts: { id: string; caption: string | null }[];
    nextCursor: string | null;
  }> {
    const start = Number(input.cursor ?? 0);
    const size = input.limit ?? 50;
    const page = this.catchUpPosts.slice(start, start + size);
    const next = start + size < this.catchUpPosts.length ? String(start + size) : null;
    return {
      postIds: page.map((p) => p.postId),
      posts: page.map((p) => ({ id: p.postId, caption: p.caption ?? null })),
      nextCursor: next,
    };
  }

  async listPostCommentsPage(input: {
    postId: string;
    cursor?: string | null;
    limit?: number;
  }): Promise<{ comments: ProviderComment[]; nextCursor: string | null }> {
    const all = this.catchUpPosts.find((p) => p.postId === input.postId)?.comments ?? [];
    const start = Number(input.cursor ?? 0);
    const size = input.limit ?? 50;
    const next = start + size < all.length ? String(start + size) : null;
    return { comments: all.slice(start, start + size), nextCursor: next };
  }

  async listConversations(): Promise<ProviderConversation[]> {
    if (this.catchUpDmAccessMissing) {
      throw new SocialProviderError("mock listConversations: account's messages unavailable", {
        code: DM_ACCESS_MISSING,
        ambiguous: false,
      });
    }
    return [...this.catchUpConversations]
      .sort((a, b) => ((a.updatedTime ?? "") < (b.updatedTime ?? "") ? 1 : -1))
      .map((c) => ({
        id: c.id,
        participantId: c.participantId,
        participantName: c.participantName,
        updatedTime: c.updatedTime,
      }));
  }

  async listCommentReplies(input: {
    accountId: string;
    postId: string;
    commentId: string;
  }): Promise<ProviderCommentReply[]> {
    return this.sends
      .filter((s) => s.kind === "comment" && s.targetId === input.commentId)
      .map((s) => ({ id: s.providerId, text: s.message, fromOwner: true, createdAt: null }));
  }

  /** Offboarding (T21): what was removed, and ids whose removal should fail once (tests). */
  readonly disconnectedAccounts: string[] = [];
  readonly deletedProfiles: string[] = [];
  readonly failRemoval = new Set<string>();

  async disconnectAccount(input: { accountId: string }): Promise<void> {
    this.failIfAsked(input.accountId, "disconnectAccount");
    this.disconnectedAccounts.push(input.accountId);
  }

  async deleteProfile(input: { profileId: string }): Promise<void> {
    this.failIfAsked(input.profileId, "deleteProfile");
    this.deletedProfiles.push(input.profileId);
  }

  private failIfAsked(id: string, operation: string): void {
    if (!this.failRemoval.delete(id)) return;
    throw new SocialProviderError(`${operation}: mock failure`, { status: 503, ambiguous: true });
  }

  async ping(): Promise<void> {}

  /** Conversions "sent" to the ad platforms, for tests. */
  readonly conversions: ServerConversion[] = [];

  async trackConversion(input: ServerConversion): Promise<void> {
    this.conversions.push(input);
  }

  /** No Zernio account behind the mock: usage isn't available. */
  async getUsageByProfile(): Promise<ProviderUsage | null> {
    return null;
  }

  async listCommentedPosts(): Promise<{ postId: string }[]> {
    return [];
  }

  async listPostComments(): Promise<ProviderComment[]> {
    return [];
  }

  /** Not complete: the mock never makes the health check treat an account as removed. */
  async getAccountsHealth(input?: { profileId: string }): Promise<AccountsHealthReport> {
    const added = input ? (this.sampleAccounts.get(input.profileId) ?? []) : [];
    return {
      accounts: added.map((a) => ({
        accountId: a.accountId,
        platform: a.platform,
        // Its own name per test business (7 Dec), so a new one is never "read before".
        username: `Sample Café ${input!.profileId.slice(-4)}`,
        status: "healthy" as const,
        needsReconnect: false,
        canPost: true,
        issues: [],
      })),
      complete: false,
    };
  }

  /** Sample-inbox mode: the sign-in "succeeds"; the app adopts it on its 20-second check. */
  private addSampleAccount(profileId: string, platform: string, accountId?: string): void {
    const list = this.sampleAccounts.get(profileId) ?? [];
    if (list.some((a) => a.platform === platform)) return;
    this.sampleAccounts.set(profileId, [
      ...list,
      { accountId: accountId ?? idFrom(`mock_${platform}`, profileId), platform },
    ]);
    if (this.catchUpConversations.length === 0 && this.catchUpPosts.length === 0) {
      const sample = mockSampleInbox();
      this.catchUpConversations = sample.conversations;
      this.catchUpPosts = sample.posts;
      this.accountPosts = sample.accountPosts;
    }
  }

  /** Ids the mock answers 404 for (tests). */
  readonly goneAccounts = new Set<string>();

  async accountExists(input: { accountId: string }): Promise<boolean> {
    return !this.goneAccounts.has(input.accountId);
  }

  /** No pictures in mock mode: brands show initials. */
  async listAccountPictures(input: { profileId: string }): Promise<AccountPicture[]> {
    return (this.profileAccounts.get(input.profileId) ?? []).map((accountId) => ({
      accountId,
      pictureUrl: null,
    }));
  }

  private record(
    kind: MockSend["kind"],
    accountId: string,
    targetId: string,
    input: { message: string; idempotencyKey: string },
  ): string {
    const existing = this.sends.find((s) => s.idempotencyKey === input.idempotencyKey);
    if (existing) return existing.providerId;
    const providerId = idFrom(`mock_${kind}`, input.idempotencyKey);
    this.sends.push({ kind, accountId, targetId, providerId, ...input });
    console.info(`[mock social] ${kind} send ${providerId} (key ${input.idempotencyKey})`);
    return providerId;
  }
}

export type SocialProviderMode = "zernio" | "mock";

/**
 * `SOCIAL_PROVIDER_MODE` wins; otherwise mock under Vitest, Zernio everywhere else. Mock is
 * refused on a Vercel production deployment, where it would silently drop replies.
 */
export function resolveSocialProviderMode(
  env: Record<string, string | undefined>,
): SocialProviderMode {
  const raw = env.SOCIAL_PROVIDER_MODE?.trim().toLowerCase();
  if (raw && raw !== "mock" && raw !== "zernio") {
    throw new Error(`SOCIAL_PROVIDER_MODE must be "mock" or "zernio", got "${raw}"`);
  }
  const mode: SocialProviderMode = (raw as SocialProviderMode) || (env.VITEST ? "mock" : "zernio");
  if (mode === "mock" && env.VERCEL_ENV === "production") {
    throw new Error("SOCIAL_PROVIDER_MODE=mock is not allowed in production");
  }
  return mode;
}

/** The next 5 slot times after `now` (UTC), for the mock queue. */
export function mockNextSlots(slots: { dayOfWeek: number; time: string }[], now: Date): string[] {
  const out: string[] = [];
  const sorted = [...slots].sort((a, b) => a.time.localeCompare(b.time));
  for (let d = 0; d < 14 && out.length < 5; d++) {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + d));
    for (const s of sorted) {
      if (s.dayOfWeek !== day.getUTCDay() || out.length >= 5) continue;
      const [h, m] = s.time.split(":").map(Number);
      const at = new Date(day.getTime() + (h * 60 + m) * 60_000);
      if (at > now) out.push(at.toISOString());
    }
  }
  return out;
}
