import { createHash, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createPost } from "@/features/publishing/posts";
import {
  approvePost,
  deleteHeldPost,
  emailApprovers,
  loadApprovers,
  saveDraft,
  sendBackPost,
} from "@/features/publishing/post-approval";
import type { Mailer } from "@/lib/email/mailer";
import { MockSocialProvider } from "@/lib/social/mock";
import type { CreatePostInput } from "@/lib/social/types";
import type { Database } from "@/lib/supabase/database.types";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// Posts Round 5, part 2: drafts and approval for the Editor role (the `member` role). An
// Editor's post is saved as waiting (nothing goes to the platforms), the Owner approves it (then
// it goes out through the normal publish path, here the in-process mock, rule 14) or sends it
// back with a note. A time that passed is never posted on its own. Drafts are per brand.
class RecordingPosts extends MockSocialProvider {
  calls: CreatePostInput[] = [];
  validations = 0;
  override async createPost(input: CreatePostInput) {
    this.calls.push(input);
    return super.createPost(input);
  }
  override async validatePost(...args: Parameters<MockSocialProvider["validatePost"]>) {
    this.validations += 1;
    return super.validatePost(...args);
  }
}

const db = serviceClient();
const userIds: string[] = [];
const tenantIds: string[] = [];
let org: string;
let brandA: string;
let brandB: string;
let accountA: string;
let owner: { userId: string; email: string; client: SupabaseClient<Database> };
let jonah: { userId: string; email: string; client: SupabaseClient<Database> };
let lee: { userId: string; email: string; client: SupabaseClient<Database> };
let outsider: { userId: string; email: string; client: SupabaseClient<Database> };
let social: RecordingPosts;
const deps = () => ({ db, social: () => social });
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

async function signUp(fullName?: string) {
  const email = uniqueEmail();
  const { data, error } = await anonClient().auth.signUp({
    email,
    password: "password123",
    ...(fullName ? { options: { data: { full_name: fullName } } } : {}),
  });
  if (error) throw error;
  userIds.push(data.user!.id);
  const token = data.session!.access_token;
  const client = createClient<Database>(inject("supabaseUrl"), inject("supabaseAnonKey"), {
    accessToken: async () => token,
  });
  return { userId: data.user!.id, email, client };
}

async function invite(user: { userId: string; email: string }, brand: string) {
  const token = `t-${randomUUID()}`;
  const { error } = await db.rpc("invite_member", {
    p_org: org,
    p_actor: owner.userId,
    p_email: user.email,
    p_role: "member",
    p_all_brands: false,
    p_tenant_ids: [brand],
    p_token_hash: hash(token),
  });
  if (error) throw error;
  const { data } = await db.rpc("accept_invite", {
    p_token_hash: hash(token),
    p_user: user.userId,
  });
  expect(data![0].status).toBe("joined");
}

const inHours = (h: number) => new Date(Math.ceil((Date.now() + h * 3_600_000) / 60_000) * 60_000);

async function editorPost(content: string, scheduledFor: Date | null, extra = {}) {
  const r = await createPost(deps(), {
    tenantId: brandA,
    userId: jonah.userId,
    content,
    accountIds: [accountA],
    scheduledFor,
    media: [{ url: "https://cdn.example.com/menu.jpg", type: "image", width: 1080, height: 1080 }],
    hold: "approval",
    ...extra,
  });
  if (!r.ok) throw new Error(`createPost failed: ${r.error}`);
  return r;
}

const row = async (id: string) =>
  (
    await db
      .from("posts")
      .select(
        "status, scheduled_for, zernio_post_id, submitted_by, reviewed_by, review_note, repeat_id, repeat_plan, created_by",
      )
      .eq("id", id)
      .single()
  ).data!;

const audits = async (postId: string) =>
  (
    await db
      .from("audit_log")
      .select("action")
      .eq("tenant_id", brandA)
      .contains("details", { postId })
      .order("created_at")
  ).data!.map((a) => a.action);

beforeAll(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = inject("supabaseUrl");
  process.env.SUPABASE_SERVICE_ROLE_KEY = inject("supabaseServiceKey");
  owner = await signUp("Maya Cruz");
  const { data: orgId, error } = await db.rpc("create_organization", {
    p_user: owner.userId,
    p_name: "Approval Group",
  });
  if (error) throw error;
  org = orgId!;
  for (const name of ["Approval Cafe", "Other Cafe"]) {
    const { data } = await db.rpc("create_brand_in_org", {
      p_org: org,
      p_actor: owner.userId,
      p_name: name,
    });
    tenantIds.push(data![0].tenant_id);
  }
  [brandA, brandB] = tenantIds;
  const { data: account } = await db
    .from("social_accounts")
    .insert({
      tenant_id: brandA,
      zernio_account_id: `acc_${randomUUID().slice(0, 8)}`,
      platform: "instagram",
      username: "approvalcafe",
    })
    .select("id")
    .single();
  accountA = account!.id;
  jonah = await signUp("Jonah Reyes");
  lee = await signUp("Lee Tan");
  outsider = await signUp("Sam Other");
  await invite(jonah, brandA);
  await invite(lee, brandA);
  await invite(outsider, brandB);
});

afterAll(async () => {
  for (const id of tenantIds) await db.from("tenants").delete().eq("id", id);
  await db.from("organizations").delete().eq("id", org);
  for (const id of userIds) {
    await db.from("organizations").delete().eq("personal_of", id);
    await db.auth.admin.deleteUser(id);
  }
});

describe("approval for the Editor role (Posts Round 5, part 2)", () => {
  it("saves an Editor's post as waiting: checked, but nothing sent to the platforms", async () => {
    social = new RecordingPosts();
    const r = await editorPost("New winter menu is here", inHours(24));
    expect(r.outcome).toBe("approval");
    expect(social.calls).toHaveLength(0);
    // The platforms' dry run still checks it, so the Owner approves something that can go out.
    expect(social.validations).toBe(1);
    expect(await row(r.postId)).toMatchObject({
      status: "waiting_approval",
      zernio_post_id: null,
      submitted_by: jonah.userId,
      created_by: jonah.userId,
    });
    expect(await audits(r.postId)).toEqual(["post_sent_for_approval"]);
  });

  it("names the brand's Owners and Admins and emails them", async () => {
    const approvers = await loadApprovers(db, brandA);
    expect(approvers.map((a) => a.name)).toEqual(["Maya"]);
    const r = await editorPost("Soup is back", inHours(30));
    const sent: string[][] = [];
    const mailer: Mailer = {
      async send(email) {
        sent.push(email.to);
        expect(email.subject).toBe('Jonah wants to post "Soup is back"');
        return { providerId: null, mode: "logged" };
      },
    };
    const n = await emailApprovers(
      { db, mailer, appUrl: "http://localhost:3000" },
      { tenantId: brandA, postId: r.postId, timeZone: "UTC" },
    );
    expect(n).toBe(1);
    expect(sent).toEqual([[owner.email]]);
    // Turned off in Settings → Notifications: no email.
    await db.from("email_opt_outs").insert({ user_id: owner.userId, kind: "post_approval" });
    expect(
      await emailApprovers(
        { db, mailer, appUrl: "http://localhost:3000" },
        { tenantId: brandA, postId: r.postId, timeZone: "UTC" },
      ),
    ).toBe(0);
    await db.from("email_opt_outs").delete().eq("user_id", owner.userId);
  });

  it("approves: the post goes out through the publish path at the picked time", async () => {
    social = new RecordingPosts();
    const at = inHours(48);
    const r = await editorPost("Approve me", at);
    const approved = await approvePost(deps(), {
      tenantId: brandA,
      userId: owner.userId,
      postId: r.postId,
    });
    expect(approved).toMatchObject({ ok: true, outcome: "scheduled", at: at.toISOString() });
    expect(social.calls).toHaveLength(1);
    expect(social.calls[0].publishAt?.toISOString()).toBe(at.toISOString());
    const after = await row(r.postId);
    expect(after).toMatchObject({ status: "scheduled", reviewed_by: owner.userId });
    expect(after.zernio_post_id).toBeTruthy();
    // A second Approve finds nothing waiting (no second send).
    expect(
      await approvePost(deps(), { tenantId: brandA, userId: owner.userId, postId: r.postId }),
    ).toEqual({ ok: false, error: "gone" });
    expect(social.calls).toHaveLength(1);
    // Then the publish path's own row (handed to the platforms).
    expect(await audits(r.postId)).toEqual([
      "post_sent_for_approval",
      "post_approved",
      "post_submitted",
    ]);
  });

  it("never posts a passed time on its own: asks, then Post now or a new time", async () => {
    social = new RecordingPosts();
    const r = await editorPost("Lunch special", inHours(2));
    // Its time passes while it waits.
    await db
      .from("posts")
      .update({ scheduled_for: new Date(Date.now() - 3_600_000).toISOString() })
      .eq("id", r.postId);
    expect(
      await approvePost(deps(), { tenantId: brandA, userId: owner.userId, postId: r.postId }),
    ).toEqual({ ok: false, error: "passed", canPostNow: true });
    expect((await row(r.postId)).status).toBe("waiting_approval");
    expect(social.calls).toHaveLength(0);
    // A new time in the past is refused too.
    expect(
      await approvePost(deps(), {
        tenantId: brandA,
        userId: owner.userId,
        postId: r.postId,
        choice: { at: new Date(Date.now() + 60_000) },
      }),
    ).toEqual({ ok: false, error: "too_soon" });
    const now = await approvePost(deps(), {
      tenantId: brandA,
      userId: owner.userId,
      postId: r.postId,
      choice: { now: true },
    });
    expect(now).toMatchObject({ ok: true, outcome: "published", at: null });
    expect(social.calls).toHaveLength(1);
    expect(social.calls[0].publishAt).toBeNull();
  });

  it("sends back with a note; the Editor's edit sends it for approval again", async () => {
    social = new RecordingPosts();
    const r = await editorPost("Holiday hours", inHours(72));
    expect(
      await sendBackPost(db, {
        tenantId: brandA,
        userId: owner.userId,
        postId: r.postId,
        note: "Say we close at 3 on the 24th.",
      }),
    ).toEqual({ ok: true });
    expect(await row(r.postId)).toMatchObject({
      status: "sent_back",
      review_note: "Say we close at 3 on the 24th.",
      reviewed_by: owner.userId,
    });
    // Approving a sent-back post does nothing.
    expect(
      await approvePost(deps(), { tenantId: brandA, userId: owner.userId, postId: r.postId }),
    ).toEqual({ ok: false, error: "gone" });
    const again = await createPost(deps(), {
      tenantId: brandA,
      userId: jonah.userId,
      content: "Holiday hours: we close at 3 on the 24th",
      accountIds: [accountA],
      media: [
        { url: "https://cdn.example.com/hours.jpg", type: "image", width: 1080, height: 1080 },
      ],
      scheduledFor: inHours(72),
      hold: "approval",
      fromHeldId: r.postId,
    });
    expect(again).toMatchObject({ ok: true, postId: r.postId, outcome: "approval" });
    expect(await row(r.postId)).toMatchObject({ status: "waiting_approval", review_note: null });
    expect(social.calls).toHaveLength(0);
    expect(await audits(r.postId)).toEqual([
      "post_sent_for_approval",
      "post_sent_back",
      "post_sent_for_approval",
    ]);
  });

  it("starts the repeat once approved; later repeats don't ask again", async () => {
    social = new RecordingPosts();
    const r = await editorPost("Weekend brunch", inHours(26), {
      repeatPlan: { every: "week", ends: "after", count: 3, timeZone: "UTC" },
    });
    expect((await row(r.postId)).repeat_id).toBeNull();
    const approved = await approvePost(deps(), {
      tenantId: brandA,
      userId: owner.userId,
      postId: r.postId,
    });
    expect(approved).toMatchObject({ ok: true, outcome: "scheduled" });
    const after = await row(r.postId);
    expect(after.repeat_id).toBeTruthy();
    expect(after.repeat_plan).toBeNull();
    const { data: rule } = await db
      .from("post_repeats")
      .select("every, max_count, created_by")
      .eq("id", after.repeat_id!)
      .single();
    expect(rule).toEqual({ every: "week", max_count: 3, created_by: owner.userId });
  });
});

describe("drafts (Posts Round 5, part 2)", () => {
  it("keeps everything with no time and sends nothing", async () => {
    social = new RecordingPosts();
    const d = await saveDraft(db, {
      tenantId: brandA,
      userId: jonah.userId,
      role: "member",
      content: "Draft: new pastries",
      media: [{ url: "https://cdn.example.com/a.jpg", type: "image" }],
      accountIds: [accountA],
      platformOptions: { instagram: { as: "story" } },
      repeatPlan: { every: "day", ends: "never", timeZone: "UTC" },
      tiktokConsent: false,
    });
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    const { data } = await db
      .from("posts")
      .select("status, scheduled_for, media, platform_options, repeat_plan, target_account_ids")
      .eq("id", d.postId)
      .single();
    expect(data).toMatchObject({
      status: "draft",
      scheduled_for: null,
      target_account_ids: [accountA],
      platform_options: { instagram: { as: "story" } },
      repeat_plan: { every: "day" },
    });
    expect(social.calls).toHaveLength(0);
    expect(social.validations).toBe(0);
  });

  it("is seen by the brand's team only (RLS by brand)", async () => {
    const d = await saveDraft(db, {
      tenantId: brandA,
      userId: jonah.userId,
      role: "member",
      content: "Secret draft",
      media: [],
      accountIds: [],
      platformOptions: {},
      repeatPlan: null,
      tiktokConsent: false,
    });
    if (!d.ok) throw new Error("draft not saved");
    const mine = await lee.client.from("posts").select("id").eq("id", d.postId);
    expect(mine.data?.map((p) => p.id)).toEqual([d.postId]);
    const other = await outsider.client.from("posts").select("id").eq("id", d.postId);
    expect(other.data).toEqual([]);
    const all = await outsider.client.from("posts").select("id").eq("status", "draft");
    expect(all.data?.some((p) => p.id === d.postId)).toBe(false);
  });

  it("is changed or deleted only by its author, Owners and Admins", async () => {
    const d = await saveDraft(db, {
      tenantId: brandA,
      userId: jonah.userId,
      role: "member",
      content: "Jonah's draft",
      media: [],
      accountIds: [],
      platformOptions: {},
      repeatPlan: null,
      tiktokConsent: false,
    });
    if (!d.ok) throw new Error("draft not saved");
    expect(
      await saveDraft(db, {
        tenantId: brandA,
        userId: lee.userId,
        role: "member",
        draftId: d.postId,
        content: "Lee was here",
        media: [],
        accountIds: [],
        platformOptions: {},
        repeatPlan: null,
        tiktokConsent: false,
      }),
    ).toEqual({ ok: false, error: "not_yours" });
    expect(
      await deleteHeldPost(db, {
        tenantId: brandA,
        userId: lee.userId,
        role: "member",
        postId: d.postId,
      }),
    ).toEqual({ ok: false, error: "not_yours" });
    // Another brand's id can't be reached through this brand.
    expect(
      await deleteHeldPost(db, {
        tenantId: brandB,
        userId: owner.userId,
        role: "owner",
        postId: d.postId,
      }),
    ).toEqual({ ok: false, error: "gone" });
    expect(
      await deleteHeldPost(db, {
        tenantId: brandA,
        userId: owner.userId,
        role: "owner",
        postId: d.postId,
      }),
    ).toEqual({ ok: true });
    expect(await audits(d.postId)).toEqual(["post_draft_saved", "post_draft_deleted"]);
  });

  it("becomes the post (same row) when it's sent", async () => {
    social = new RecordingPosts();
    const d = await saveDraft(db, {
      tenantId: brandA,
      userId: jonah.userId,
      role: "member",
      content: "From a draft",
      media: [],
      accountIds: [accountA],
      platformOptions: {},
      repeatPlan: null,
      tiktokConsent: false,
    });
    if (!d.ok) throw new Error("draft not saved");
    const r = await editorPost("From a draft, finished", inHours(20), { fromHeldId: d.postId });
    expect(r.postId).toBe(d.postId);
    expect((await row(d.postId)).status).toBe("waiting_approval");
    expect(social.calls).toHaveLength(0);
  });
});
