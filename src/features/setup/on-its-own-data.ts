import "server-only";
import { checkoutPageHref } from "@/features/billing";
import type { CatchUpProgress } from "@/features/catch-up/reveal-data";
import {
  oneAnswerKind,
  ownerAnswerFrom,
  suggestAutomations,
  suggestionsDecided,
} from "@/features/automations";
import type { SuggestionsScreen } from "@/features/automations/client";
import type { ServiceClient } from "@/lib/supabase/service";
import { hasSuggestions, readAsks, readSorted } from "./on-its-own";
import { kindFromProfile } from "./starter";

// Automations round 2 (approved 9 Dec): the data for "Waggle can do these on its own" after a
// fresh read (round 3: the one-answer row follows the business type the app already knows; unknown
// is "other"). Null when the owner already answered it, or nothing to switch on (the screen is
// skipped).
// Message text is only counted here, never logged or stored.

export interface OnItsOwnData {
  screen: SuggestionsScreen;
  /** The Zernio account the read was of. */
  accountId: string;
  /** No-card start: the free month's checkout, back to setup. */
  trialHref: string;
}

/** Messages of the read looked at, at most. */
const READ_MAX = 2000;

export async function loadOnItsOwn(
  db: ServiceClient,
  input: { tenantId: string; progress: CatchUpProgress; businessName: string | null },
): Promise<OnItsOwnData | null> {
  const p = input.progress;
  // P2: once sorted, not only "ready" (a read goes back to writing replies), so no flicker.
  if (!readSorted(p.phase)) return null;
  if (await suggestionsDecided(db, input.tenantId)) return null;
  const [{ data: read }, { data: items }, { data: kb }, { data: tenant }] = await Promise.all([
    db
      .from("catch_ups")
      .select("zernio_account_id, platform")
      .eq("id", p.catchUpId)
      .eq("tenant_id", input.tenantId)
      .maybeSingle(),
    db
      .from("inbound_items")
      .select("id, text, kind, category, zernio_post_id, sender_key, author_name")
      .eq("tenant_id", input.tenantId)
      .eq("catch_up_id", p.catchUpId)
      .limit(READ_MAX),
    db
      .from("kb_entries")
      .select("title, content")
      .eq("tenant_id", input.tenantId)
      .eq("needs_check", false)
      .limit(500),
    db.from("tenants").select("business_profile").eq("id", input.tenantId).maybeSingle(),
  ]);
  if (!read?.zernio_account_id) return null;
  const businessType = kindFromProfile(tenant?.business_profile ?? "")?.key ?? "other";
  const kind = oneAnswerKind(businessType);
  const asks = readAsks(
    (items ?? []).map((i) => ({
      text: i.text ?? "",
      kind: i.kind,
      category: i.category,
      postId: i.zernio_post_id,
      sender: i.sender_key ?? i.author_name ?? i.id,
    })),
    kind,
  );
  const screen = suggestAutomations({
    platform: read.platform ?? p.platform,
    businessType,
    messages: p.commentsFound + p.messagesFound,
    ...asks,
    // Waggle doesn't read story mentions: the read can't tell (see suggestAutomations).
    storyMentions: null,
    answer: ownerAnswerFrom(kind, kb ?? []),
    businessName: input.businessName,
  });
  // PB (owner, 11 Dec): nothing to switch on (the prices line alone): the screen is skipped.
  if (!hasSuggestions(screen)) return null;
  return {
    screen,
    accountId: read.zernio_account_id,
    trialHref: checkoutPageHref({
      plan: "solo",
      interval: "month",
      returnTo: "/setup?",
      cancelPath: "/setup",
    }),
  };
}
