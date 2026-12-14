import "server-only";
import { createHash, randomBytes } from "node:crypto";
import {
  HANDOFF_TTL_MS,
  HANDOFF_WINDOW_MS,
  handoffUsable,
  isHandoffToken,
  mayMakeHandoff,
  parseHandoffPlatform,
  type HandoffPlatform,
} from "@/features/auth";

/** Connect return links one login may make in an hour (14 Dec). */
const CONNECT_BACK_PER_HOUR = 20;

/** What a one-time sign-in link is for (14 Dec): each route redeems only its own. */
export type HandoffPurpose = "switch" | "connect_back";
import type { ServiceClient } from "@/lib/supabase/service";

// Onboarding Fix 8 (approved 4 Dec): the server half of the one-time sign-in link (pure rules in
// auth/sign-in-handoff.ts). Only the token's hash is stored (sign_in_handoffs, service role only).
// Every link made and every link used is an organization_audit row, ids only (rules 10, 11).

export function hashHandoffToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function audit(
  db: ServiceClient,
  organizationId: string | null,
  action: string,
  actor: string,
  details: Record<string, string>,
): Promise<void> {
  if (!organizationId) return;
  const { error } = await db
    .from("organization_audit")
    .insert({ organization_id: organizationId, action, actor, details });
  if (error) throw new Error(`organization_audit insert failed (${action}): ${error.message}`);
}

export type MakeHandoffResult = { ok: true; token: string } | { ok: false; reason: "limit" };

/**
 * A new one-time sign-in link for this login: refused past HANDOFF_PER_HOUR in the last hour.
 * Returns the token (never stored, never logged); the caller builds the URL.
 */
export async function makeSignInHandoff(
  db: ServiceClient,
  input: {
    userId: string;
    organizationId: string | null;
    platform: HandoffPlatform;
    now: Date;
    /** 'connect_back' (14 Dec): made at a Continue tap, used only by /auth/connect-back. */
    purpose?: HandoffPurpose;
    /** How long it works (default HANDOFF_TTL_MS; the connect's return: 15 minutes). */
    ttlMs?: number;
  },
): Promise<MakeHandoffResult> {
  const purpose = input.purpose ?? "switch";
  const since = new Date(input.now.getTime() - HANDOFF_WINDOW_MS).toISOString();
  // Counted per purpose: connect taps never use up the in-app card's links.
  const { count, error: countError } = await db
    .from("sign_in_handoffs")
    .select("token_hash", { count: "exact", head: true })
    .eq("user_id", input.userId)
    .eq("purpose", purpose)
    .gte("created_at", since);
  if (countError) throw new Error(`sign-in link count failed: ${countError.message}`);
  // A connect makes one per Continue tap (some taps only open the note first): a higher cap.
  const allowed =
    purpose === "connect_back" ? (count ?? 0) < CONNECT_BACK_PER_HOUR : mayMakeHandoff(count ?? 0);
  if (!allowed) return { ok: false, reason: "limit" };

  const token = randomBytes(32).toString("base64url");
  const { error } = await db.from("sign_in_handoffs").insert({
    token_hash: hashHandoffToken(token),
    user_id: input.userId,
    organization_id: input.organizationId,
    platform: input.platform,
    purpose,
    created_at: input.now.toISOString(),
    expires_at: new Date(input.now.getTime() + (input.ttlMs ?? HANDOFF_TTL_MS)).toISOString(),
  });
  if (error) throw new Error(`sign-in link save failed: ${error.message}`);
  await audit(db, input.organizationId, "signin_handoff_created", input.userId, {
    platform: input.platform,
    purpose,
  });
  return { ok: true, token };
}

/**
 * Uses a link once: marks it used in the same statement that checks it's unused and unexpired, so
 * two opens can't both win. Returns whose it is and the platform, or null (unknown, used, expired).
 */
export async function redeemSignInHandoff(
  db: ServiceClient,
  token: unknown,
  now: Date,
  purpose: HandoffPurpose = "switch",
): Promise<{ userId: string; platform: HandoffPlatform } | null> {
  if (!isHandoffToken(token)) return null;
  const { data, error } = await db
    .from("sign_in_handoffs")
    .update({ used_at: now.toISOString() })
    .eq("token_hash", hashHandoffToken(token))
    .eq("purpose", purpose)
    .is("used_at", null)
    .gt("expires_at", now.toISOString())
    .select("user_id, organization_id, platform, expires_at, used_at")
    .maybeSingle();
  if (error) throw new Error(`sign-in link use failed: ${error.message}`);
  if (!data) return null;
  // Belt and braces: the row as updated must still have been in time.
  if (!handoffUsable({ expires_at: data.expires_at, used_at: null }, now)) return null;
  const platform = parseHandoffPlatform(data.platform);
  if (!platform) return null;
  await audit(db, data.organization_id, "signin_handoff_used", data.user_id, { platform, purpose });
  return { userId: data.user_id, platform };
}

/**
 * Reads a link without using it (14 Dec, the connect's return): whose it is, when it was made and
 * for which platform, or null (unknown, used, expired, another purpose).
 */
export async function peekSignInHandoff(
  db: ServiceClient,
  token: unknown,
  now: Date,
  purpose: HandoffPurpose,
): Promise<{
  userId: string;
  organizationId: string | null;
  platform: HandoffPlatform;
  createdAt: string;
} | null> {
  if (!isHandoffToken(token)) return null;
  const { data, error } = await db
    .from("sign_in_handoffs")
    .select("user_id, organization_id, platform, created_at")
    .eq("token_hash", hashHandoffToken(token))
    .eq("purpose", purpose)
    .is("used_at", null)
    .gt("expires_at", now.toISOString())
    .maybeSingle();
  if (error) throw new Error(`sign-in link read failed: ${error.message}`);
  const platform = data ? parseHandoffPlatform(data.platform) : null;
  if (!data || !platform) return null;
  return {
    userId: data.user_id,
    organizationId: data.organization_id,
    platform,
    createdAt: data.created_at,
  };
}
