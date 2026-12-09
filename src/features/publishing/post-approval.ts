import * as Sentry from "@sentry/nextjs";
import { writeAudit } from "@/lib/audit";
import { unconfirmedUserIds } from "@/lib/email/confirmations";
import { brandedEmail, brandedText, honeyButton, paragraph } from "@/lib/email/frame";
import type { Mailer } from "@/lib/email/mailer";
import { platformLabel } from "@/lib/social/platforms";
import type { Json } from "@/lib/supabase/database.types";
import type { ServiceClient } from "@/lib/supabase/service";
import type { OrgRole } from "@/features/orgs/client";
import {
  approvalCardLine,
  approveTiming,
  canChangeHeld,
  isHeld,
  NOTE_MAX,
  parseRepeatPlan,
  type RepeatPlan,
  personName,
  postTitle,
} from "./approval";
import { publishPost } from "./publish";
import { dateTimeIn } from "./post-time";
import { validTimeZone } from "@/lib/time/zone";
import type { PostDeps } from "./posts";
import { createRepeat } from "./repeats";
import { repeatChoiceProblem } from "./repeat-rule";

// Drafts and approval (Posts Round 5, part 2), with a brand already checked by the caller (Server
// Actions, the MCP tool). Nothing here talks to the platforms except Approve, which hands the post
// to the normal publish path (publishPost → SocialProvider) with the post's own idempotency key.

const MIN_AHEAD_MS = 5 * 60_000;

// --- Drafts -----------------------------------------------------------------------------------

export type SaveDraftResult =
  | { ok: true; postId: string }
  | { ok: false; error: "empty" | "not_yours" | "gone" | "save_failed" };

/**
 * Save draft: everything the composer has (text, files with their order and crops, accounts, each
 * platform's choices, the Repeat choice) with no time. Nothing is sent anywhere. A draft opened
 * again is saved over itself, by its author or an Owner or Admin.
 */
export async function saveDraft(
  db: ServiceClient,
  input: {
    tenantId: string;
    userId: string;
    role: OrgRole;
    draftId?: string;
    content: string;
    media: Json;
    accountIds: string[];
    platformOptions: Json;
    repeatPlan: RepeatPlan | null;
    tiktokConsent: boolean;
    now?: Date;
  },
): Promise<SaveDraftResult> {
  const now = input.now ?? new Date();
  const files = Array.isArray(input.media) ? input.media.length : 0;
  if (!input.content.trim() && !files) return { ok: false, error: "empty" };
  // Only the brand's own accounts (the database checks again).
  const { data: owned } = input.accountIds.length
    ? await db
        .from("social_accounts")
        .select("id")
        .eq("tenant_id", input.tenantId)
        .in("id", input.accountIds)
    : { data: [] as { id: string }[] };
  const row = {
    content: input.content,
    media: input.media,
    target_account_ids: (owned ?? []).map((a) => a.id),
    platform_options: input.platformOptions,
    repeat_plan: (input.repeatPlan as Json) ?? null,
    scheduled_for: null,
    queued: false,
    tiktok_consent_at: input.tiktokConsent ? now.toISOString() : null,
    updated_at: now.toISOString(),
  };
  if (input.draftId) {
    const existing = await heldRow(db, input.tenantId, input.draftId);
    if (!existing || existing.status !== "draft") return { ok: false, error: "gone" };
    if (!canChangeHeld({ role: input.role, userId: input.userId }, existing)) {
      return { ok: false, error: "not_yours" };
    }
    const { data, error } = await db
      .from("posts")
      .update(row)
      .eq("id", input.draftId)
      .eq("tenant_id", input.tenantId)
      .eq("status", "draft")
      .select("id")
      .maybeSingle();
    if (error) return { ok: false, error: "save_failed" };
    if (!data) return { ok: false, error: "gone" };
    await writeAudit(db, {
      tenantId: input.tenantId,
      action: "post_draft_saved",
      actor: input.userId,
      details: { postId: data.id, files, accounts: row.target_account_ids.length, again: true },
    });
    return { ok: true, postId: data.id };
  }
  const { data, error } = await db
    .from("posts")
    .insert({ ...row, tenant_id: input.tenantId, status: "draft", created_by: input.userId })
    .select("id")
    .single();
  if (error) return { ok: false, error: "save_failed" };
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "post_draft_saved",
    actor: input.userId,
    details: { postId: data.id, files, accounts: row.target_account_ids.length },
  });
  return { ok: true, postId: data.id };
}

/** A draft or held post of this brand, with who made it. */
export async function heldRow(db: ServiceClient, tenantId: string, postId: string) {
  const { data } = await db
    .from("posts")
    .select(
      "id, status, content, created_by, submitted_by, scheduled_for, queued, repeat_plan, target_account_ids",
    )
    .eq("id", postId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  return data;
}

export type DeleteHeldResult = { ok: true } | { ok: false; error: "not_yours" | "gone" };

/** Delete draft (or a waiting / sent-back post): only a post Waggle kept to itself. */
export async function deleteHeldPost(
  db: ServiceClient,
  input: { tenantId: string; userId: string; role: OrgRole; postId: string },
): Promise<DeleteHeldResult> {
  const row = await heldRow(db, input.tenantId, input.postId);
  if (!row || !isHeld(row.status)) return { ok: false, error: "gone" };
  if (!canChangeHeld({ role: input.role, userId: input.userId }, row)) {
    return { ok: false, error: "not_yours" };
  }
  const { data } = await db
    .from("posts")
    .delete()
    .eq("id", row.id)
    .eq("tenant_id", input.tenantId)
    .eq("status", row.status)
    .select("id");
  if (!data?.length) return { ok: false, error: "gone" };
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: row.status === "draft" ? "post_draft_deleted" : "post_held_deleted",
    actor: input.userId,
    details: { postId: row.id, status: row.status },
  });
  return { ok: true };
}

// --- Approve and send back --------------------------------------------------------------------

export type ApproveResult =
  | {
      ok: true;
      outcome: "scheduled" | "published" | "queued" | "waiting" | "failed";
      at: string | null;
      error?: string;
      /** The repeat couldn't start (the post itself is approved). */
      repeatProblem?: string;
    }
  | { ok: false; error: "gone" | "too_soon" }
  /** The picked time has passed: the Owner chooses Post now or a new time. */
  | { ok: false; error: "passed"; canPostNow: boolean };

/**
 * Approve (Owners and Admins): the post goes out through the normal publish path at the time the
 * Editor picked. A time that has passed is never posted on its own: the Owner picks Post now or a
 * new time (`choice`). A repeat rule waiting with it starts now; later repeats don't ask again.
 */
export async function approvePost(
  deps: PostDeps & { now?: Date },
  input: {
    tenantId: string;
    userId: string;
    postId: string;
    choice?: { now: true } | { at: Date };
  },
): Promise<ApproveResult> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  const row = await heldRow(db, input.tenantId, input.postId);
  if (!row || row.status !== "waiting_approval") return { ok: false, error: "gone" };
  const plan = parseRepeatPlan(row.repeat_plan);

  let scheduledFor: string | null;
  let queued = row.queued;
  if (input.choice && "now" in input.choice) {
    if (plan) return { ok: false, error: "passed", canPostNow: false };
    scheduledFor = null;
    queued = false;
  } else if (input.choice) {
    if (input.choice.at.getTime() < now.getTime() + MIN_AHEAD_MS) {
      return { ok: false, error: "too_soon" };
    }
    scheduledFor = input.choice.at.toISOString();
    queued = false;
  } else {
    const timing = approveTiming({ ...row, repeats: !!plan }, now);
    if (timing.kind === "passed") {
      return { ok: false, error: "passed", canPostNow: timing.canPostNow };
    }
    scheduledFor = timing.kind === "at" ? timing.at.toISOString() : null;
  }
  // The repeat's end must still work with its first time (a new time can pass its end date).
  const repeatProblem =
    plan && scheduledFor ? repeatChoiceProblem(plan, new Date(scheduledFor), plan.timeZone) : null;

  // Waiting → queued, once (a second Approve finds nothing to change).
  const { data: claimed } = await db
    .from("posts")
    .update({
      status: "queued",
      scheduled_for: scheduledFor,
      queued,
      reviewed_by: input.userId,
      reviewed_at: now.toISOString(),
      review_note: null,
      repeat_plan: null,
      next_attempt_at: null,
      updated_at: now.toISOString(),
    })
    .eq("id", row.id)
    .eq("tenant_id", input.tenantId)
    .eq("status", "waiting_approval")
    .select("id");
  if (!claimed?.length) return { ok: false, error: "gone" };
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "post_approved",
    actor: input.userId,
    details: {
      postId: row.id,
      submittedBy: row.submitted_by,
      when: queued ? "queue" : scheduledFor ? "at" : "now",
      ...(input.choice ? { newTime: true } : {}),
      ...(plan ? { repeats: true } : {}),
    },
  });

  const published = await publishPost({ db, social: deps.social, now }, row.id);
  let repeatNote: string | undefined;
  if (plan && published.outcome !== "failed") {
    if (repeatProblem) {
      repeatNote = repeatProblem;
    } else {
      try {
        // Created by the Owner who approved it: later repeats go out without asking again.
        const id = await createRepeat(db, {
          tenantId: input.tenantId,
          userId: input.userId,
          postId: row.id,
          choice: plan,
          timeZone: plan.timeZone,
        });
        if (!id) repeatNote = "The post is approved, but its repeat couldn't start.";
      } catch (error) {
        Sentry.captureException(error, { extra: { postId: row.id, step: "approveRepeat" } });
        repeatNote = "The post is approved, but its repeat couldn't start.";
      }
    }
  }
  const at = scheduledFor;
  const extra = repeatNote ? { repeatProblem: repeatNote } : {};
  if (published.outcome === "failed") {
    return { ok: true, outcome: "failed", at, error: published.error, ...extra };
  }
  if (published.outcome === "retry_later") return { ok: true, outcome: "waiting", at, ...extra };
  return {
    ok: true,
    outcome: queued ? "queued" : scheduledFor ? "scheduled" : "published",
    at,
    ...extra,
  };
}

export type SendBackResult = { ok: true } | { ok: false; error: "gone" };

/** Send back with a note (Owners and Admins): the Editor sees the note on the post. */
export async function sendBackPost(
  db: ServiceClient,
  input: { tenantId: string; userId: string; postId: string; note: string; now?: Date },
): Promise<SendBackResult> {
  const now = input.now ?? new Date();
  const note = input.note.trim().slice(0, NOTE_MAX);
  const { data } = await db
    .from("posts")
    .update({
      status: "sent_back",
      review_note: note || null,
      reviewed_by: input.userId,
      reviewed_at: now.toISOString(),
      updated_at: now.toISOString(),
    })
    .eq("id", input.postId)
    .eq("tenant_id", input.tenantId)
    .eq("status", "waiting_approval")
    .select("id, submitted_by");
  if (!data?.length) return { ok: false, error: "gone" };
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "post_sent_back",
    actor: input.userId,
    // The note's length, not its words.
    details: { postId: input.postId, submittedBy: data[0].submitted_by, noteLength: note.length },
  });
  return { ok: true };
}

// --- Who approves, and their email ------------------------------------------------------------

export interface Approver {
  userId: string;
  name: string;
  email: string;
}

/** The brand's Owners and Admins (of the whole organization, or of this brand). */
export async function loadApprovers(db: ServiceClient, tenantId: string): Promise<Approver[]> {
  const people = await loadPeople(db, tenantId);
  return people.filter((p) => p.role === "owner" || p.role === "admin");
}

/** Everyone on the brand's team with their first name (author names on cards and drafts). */
export async function loadPeople(
  db: ServiceClient,
  tenantId: string,
): Promise<(Approver & { role: string })[]> {
  const { data: tenant } = await db
    .from("tenants")
    .select("organization_id")
    .eq("id", tenantId)
    .maybeSingle();
  if (!tenant?.organization_id) return [];
  const { data: team, error } = await db.rpc("organization_team", {
    p_org: tenant.organization_id,
  });
  if (error) throw new Error(`team lookup failed: ${error.message}`);
  return (team ?? [])
    .filter((m) => m.all_brands || m.tenant_ids.includes(tenantId))
    .map((m) => ({
      userId: m.user_id,
      name: personName(m.full_name, m.email),
      email: m.email,
      role: m.role,
    }));
}

/** The business's time zone (Your plan), for times in an email sent without a browser's zone. */
async function businessTimeZone(db: ServiceClient, tenantId: string): Promise<string> {
  const { data: tenant } = await db
    .from("tenants")
    .select("organization_id")
    .eq("id", tenantId)
    .maybeSingle();
  if (!tenant?.organization_id) return "UTC";
  const { data } = await db
    .from("org_billing")
    .select("time_zone")
    .eq("organization_id", tenant.organization_id)
    .maybeSingle();
  return validTimeZone(data?.time_zone ?? null);
}

/** The email an Owner or Admin gets when a post waits for their OK. */
export function approvalEmail(input: {
  businessName: string;
  author: string;
  content: string;
  when: string;
  platforms: string[];
  appUrl: string;
}): { subject: string; text: string; html: string } {
  const base = input.appUrl.replace(/\/+$/, "");
  const settingsUrl = `${base}/settings/notifications`;
  const because = `an Owner or Admin of ${input.businessName}`;
  const title = "A post is waiting for your OK";
  const line = approvalCardLine(input);
  const after = "It goes out once you approve it, never on its own.";
  const button = { href: `${base}/today`, label: "Review it" };
  const footer = "Turn these emails off in Settings → Notifications.";
  return {
    subject: `${input.author || "A teammate"} wants to post "${postTitle(input.content, 50)}"`,
    html: brandedEmail({
      eyebrow: { text: "Needs your OK", tone: "honey" },
      title,
      bodyHtml:
        paragraph(line) +
        paragraph(after) +
        `<div style="margin:4px 0 20px">${honeyButton(button.href, button.label)}</div>` +
        paragraph(footer, { muted: true }),
      button: null,
      businessName: input.businessName,
      because,
      settingsUrl,
      preheader: line.slice(0, 120),
    }),
    text: brandedText({
      title,
      lines: [line, "", after, "", `${button.label}: ${button.href}`, "", footer],
      because,
      settingsUrl,
    }),
  };
}

/**
 * Emails the brand's Owners and Admins that a post waits for their OK (confirmed logins only;
 * not someone who turned it off in Settings → Notifications). One email per person per
 * submission (the mailer's idempotency key). Never throws: the post is already saved.
 */
export async function emailApprovers(
  deps: { db: ServiceClient; mailer: Mailer; appUrl: string },
  input: { tenantId: string; postId: string; timeZone?: string },
): Promise<number> {
  const { db } = deps;
  try {
    const timeZone = input.timeZone ?? (await businessTimeZone(db, input.tenantId));
    const [{ data: post }, { data: tenant }, approvers] = await Promise.all([
      db
        .from("posts")
        .select(
          "id, content, scheduled_for, queued, submitted_by, submitted_at, target_account_ids, status",
        )
        .eq("id", input.postId)
        .eq("tenant_id", input.tenantId)
        .maybeSingle(),
      db.from("tenants").select("name").eq("id", input.tenantId).maybeSingle(),
      loadPeople(db, input.tenantId),
    ]);
    if (!post || post.status !== "waiting_approval" || !tenant) return 0;
    const to = approvers.filter(
      (p) => (p.role === "owner" || p.role === "admin") && p.userId !== post.submitted_by,
    );
    const unconfirmed = await unconfirmedUserIds(
      db,
      to.map((p) => p.userId),
    );
    const confirmed = to.filter((p) => p.email && !unconfirmed.has(p.userId));
    const { data: off } = confirmed.length
      ? await db
          .from("email_opt_outs")
          .select("user_id")
          .eq("kind", "post_approval")
          .in(
            "user_id",
            confirmed.map((p) => p.userId),
          )
      : { data: [] as { user_id: string }[] };
    const optedOut = new Set((off ?? []).map((o) => o.user_id));
    const recipients = confirmed.filter((p) => !optedOut.has(p.userId));
    if (!recipients.length) return 0;
    const { data: accounts } = await db
      .from("social_accounts")
      .select("platform")
      .eq("tenant_id", input.tenantId)
      .in("id", post.target_account_ids);
    const author = approvers.find((p) => p.userId === post.submitted_by)?.name ?? "";
    const email = approvalEmail({
      businessName: tenant.name,
      author,
      content: post.content,
      when: post.queued
        ? "Next free time"
        : post.scheduled_for
          ? dateTimeIn(post.scheduled_for, timeZone)
          : "As soon as it's approved",
      platforms: (accounts ?? []).map((a) => platformLabel(a.platform)),
      appUrl: deps.appUrl,
    });
    for (const r of recipients) {
      await deps.mailer.send({
        to: [r.email],
        ...email,
        idempotencyKey: `post-approval:${post.id}:${post.submitted_at ?? ""}:${r.userId}`,
      });
    }
    await writeAudit(db, {
      tenantId: input.tenantId,
      action: "post_approval_emailed",
      actor: "system",
      details: { postId: post.id, recipients: recipients.length },
    });
    return recipients.length;
  } catch (error) {
    Sentry.captureException(error, { extra: { postId: input.postId, step: "emailApprovers" } });
    return 0;
  }
}
