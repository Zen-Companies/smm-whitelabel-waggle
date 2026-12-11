import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { brandedEmail, brandedText, paragraph } from "@/lib/email/frame";
import type { Email } from "@/lib/email/mailer";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  FINISH_LINK_TTL_MS,
  FINISH_WINDOW_MS,
  finishEmailCopy,
  finishLinkUsable,
  isFinishPlatform,
  isFinishToken,
  mayMakeFinishLink,
  type FinishPlatform,
} from "./connect-finish";

// "Finish on my computer" (approved 9 Dec): the server half of the one-time link (pure rules in
// connect-finish.ts). Only the token's SHA-256 hash is stored (connect_finish_links, service role
// only). The token itself goes only into the email; it is never stored or logged.

export function hashFinishToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export type MakeFinishLinkResult =
  { ok: true; token: string; linkId: string } | { ok: false; reason: "limit" };

/** A new link for this login, business and platform: refused past 3 in the last hour. */
export async function makeFinishLink(
  db: ServiceClient,
  input: {
    tenantId: string;
    userId: string;
    platform: FinishPlatform;
    attemptId: string | null;
    now: Date;
  },
): Promise<MakeFinishLinkResult> {
  const since = new Date(input.now.getTime() - FINISH_WINDOW_MS).toISOString();
  const { count, error: countError } = await db
    .from("connect_finish_links")
    .select("id", { count: "exact", head: true })
    .eq("user_id", input.userId)
    .gte("created_at", since);
  if (countError) throw new Error(`finish link count failed: ${countError.message}`);
  if (!mayMakeFinishLink(count ?? 0)) return { ok: false, reason: "limit" };

  const token = randomBytes(32).toString("base64url");
  const { data, error } = await db
    .from("connect_finish_links")
    .insert({
      token_hash: hashFinishToken(token),
      tenant_id: input.tenantId,
      user_id: input.userId,
      platform: input.platform,
      attempt_id: input.attemptId,
      created_at: input.now.toISOString(),
      expires_at: new Date(input.now.getTime() + FINISH_LINK_TTL_MS).toISOString(),
    })
    .select("id")
    .single();
  if (error) throw new Error(`finish link save failed: ${error.message}`);
  return { ok: true, token, linkId: data.id };
}

export interface FinishLink {
  id: string;
  tenantId: string;
  userId: string;
  platform: FinishPlatform;
  attemptId: string | null;
}

const COLUMNS = "id, tenant_id, user_id, platform, attempt_id, expires_at, used_at";

function toLink(row: {
  id: string;
  tenant_id: string;
  user_id: string;
  platform: string;
  attempt_id: string | null;
}): FinishLink | null {
  if (!isFinishPlatform(row.platform)) return null;
  return {
    id: row.id,
    tenantId: row.tenant_id,
    userId: row.user_id,
    platform: row.platform,
    attemptId: row.attempt_id,
  };
}

/**
 * Reads a link without using it (to tell a signed-in someone-else apart before anything changes).
 * Null when unknown, used or expired.
 */
export async function peekFinishLink(
  db: ServiceClient,
  token: unknown,
  now: Date,
): Promise<FinishLink | null> {
  if (!isFinishToken(token)) return null;
  const { data, error } = await db
    .from("connect_finish_links")
    .select(COLUMNS)
    .eq("token_hash", hashFinishToken(token))
    .maybeSingle();
  if (error) throw new Error(`finish link read failed: ${error.message}`);
  if (!data || !finishLinkUsable(data, now)) return null;
  return toLink(data);
}

/**
 * Uses a link once: marks it used in the same statement that checks it's unused and unexpired, so
 * two opens can't both win. Null when unknown, used or expired.
 */
export async function redeemFinishLink(
  db: ServiceClient,
  token: unknown,
  now: Date,
): Promise<FinishLink | null> {
  if (!isFinishToken(token)) return null;
  const { data, error } = await db
    .from("connect_finish_links")
    .update({ used_at: now.toISOString() })
    .eq("token_hash", hashFinishToken(token))
    .is("used_at", null)
    .gt("expires_at", now.toISOString())
    .select(COLUMNS)
    .maybeSingle();
  if (error) throw new Error(`finish link use failed: ${error.message}`);
  if (!data) return null;
  // Belt and braces: the row as updated must still have been in time.
  if (!finishLinkUsable({ expires_at: data.expires_at, used_at: null }, now)) return null;
  return toLink(data);
}

/**
 * A finish link for this business and platform was used within the last 2 hours (the phone says
 * "Finished on your computer." once the account is in).
 */
export async function finishedOnComputer(
  db: ServiceClient,
  input: { tenantId: string; platform: string; now: Date },
): Promise<boolean> {
  const since = new Date(input.now.getTime() - 2 * 60 * 60_000).toISOString();
  const { count, error } = await db
    .from("connect_finish_links")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", input.tenantId)
    .eq("platform", input.platform)
    .not("used_at", "is", null)
    .gte("used_at", since);
  if (error) throw new Error(`finish link lookup failed: ${error.message}`);
  return (count ?? 0) > 0;
}

/** The email (board C1), in Waggle's email frame. */
export function finishEmail(input: {
  to: string;
  firstName: string;
  business: string;
  label: string;
  url: string;
  linkId: string;
}): Email {
  const copy = finishEmailCopy(input);
  const button = { href: input.url, label: copy.button };
  const because = `connecting ${input.label} for ${input.business}`;
  return {
    to: [input.to],
    subject: copy.subject,
    html: brandedEmail({
      title: copy.title,
      bodyHtml: paragraph(copy.body),
      button,
      footnote: copy.small,
      businessName: input.business,
      because,
      preheader: copy.body,
    }),
    text: brandedText({
      title: copy.title,
      lines: [copy.body],
      button,
      footnote: copy.small,
      because,
    }),
    idempotencyKey: `connect-finish-${input.linkId}`,
  };
}
