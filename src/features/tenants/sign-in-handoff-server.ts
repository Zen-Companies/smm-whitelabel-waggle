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
  },
): Promise<MakeHandoffResult> {
  const since = new Date(input.now.getTime() - HANDOFF_WINDOW_MS).toISOString();
  const { count, error: countError } = await db
    .from("sign_in_handoffs")
    .select("token_hash", { count: "exact", head: true })
    .eq("user_id", input.userId)
    .gte("created_at", since);
  if (countError) throw new Error(`sign-in link count failed: ${countError.message}`);
  if (!mayMakeHandoff(count ?? 0)) return { ok: false, reason: "limit" };

  const token = randomBytes(32).toString("base64url");
  const { error } = await db.from("sign_in_handoffs").insert({
    token_hash: hashHandoffToken(token),
    user_id: input.userId,
    organization_id: input.organizationId,
    platform: input.platform,
    created_at: input.now.toISOString(),
    expires_at: new Date(input.now.getTime() + HANDOFF_TTL_MS).toISOString(),
  });
  if (error) throw new Error(`sign-in link save failed: ${error.message}`);
  await audit(db, input.organizationId, "signin_handoff_created", input.userId, {
    platform: input.platform,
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
): Promise<{ userId: string; platform: HandoffPlatform } | null> {
  if (!isHandoffToken(token)) return null;
  const { data, error } = await db
    .from("sign_in_handoffs")
    .update({ used_at: now.toISOString() })
    .eq("token_hash", hashHandoffToken(token))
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
  await audit(db, data.organization_id, "signin_handoff_used", data.user_id, { platform });
  return { userId: data.user_id, platform };
}
