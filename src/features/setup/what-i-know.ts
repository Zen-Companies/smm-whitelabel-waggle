import "server-only";
import { platformLabel } from "@/lib/social/platforms";
import type { ServiceClient } from "@/lib/supabase/service";
import { nameTag } from "./brand-name";
import { knownFacts, type FactField, type KbRow } from "./chat-fields";
import { customKindFromProfile, kindFromProfile } from "./starter";

// "What I know" (board "Answering chat round 2", approved 2 Dec): before the catch-up chat answers
// anything, Worker Bee shows the business info it answers from, as setup step 3 did. The same
// facts (business info entries), each with where it came from when Waggle found it (not checked
// yet), missing ones marked. Free users never see setup step 3, so this is where they check it.

export const KNOW_FIELDS = ["hours", "address", "contact", "price"] as const;
export type KnowField = (typeof KNOW_FIELDS)[number] & FactField;

export const KNOW_LABEL: Record<KnowField, string> = {
  hours: "Hours",
  address: "Address",
  contact: "Contact",
  price: "Prices",
};

export interface KnowFact {
  field: KnowField;
  label: string;
  entryId: string | null;
  value: string | null;
  /** "from Instagram" while Waggle found it and nobody checked it yet. */
  from: string | null;
}

export interface WhatIKnow {
  /**
   * The business's name, editable (Febron, 2 Dec): null when nothing was read from the account
   * (never "Your business"); `from` while it's a guess read from the account, not checked yet.
   */
  business: { name: string | null; kind: string | null; from: string | null };
  facts: KnowFact[];
}

function sourceWord(source: string | null): string {
  if (source === "google_listing") return "from Google";
  if (source === "website") return "from your website";
  // Try it first (review fix 6, 15 Dec): what the owner typed or photographed.
  if (source === "owner_demo") return "from what you told me";
  return source === "facebook_page" ? "from Facebook" : "from Instagram";
}

/** Pure: the facts list from business info rows (the first entry of each field). */
export function knowFactsOf(rows: readonly KbRow[]): KnowFact[] {
  const known = knownFacts(rows);
  return KNOW_FIELDS.map((field) => {
    const k = known.find((x) => x.field === field);
    const row = k ? rows.find((r) => r.id === k.id) : undefined;
    return {
      field,
      label: KNOW_LABEL[field],
      entryId: row?.id ?? null,
      value: row?.content?.trim() || null,
      from: row?.needs_check ? sourceWord(row.found_source) : null,
    };
  });
}

export async function loadWhatIKnow(db: ServiceClient, tenantId: string): Promise<WhatIKnow> {
  const [{ data: tenant }, { data: kb }] = await Promise.all([
    db
      .from("tenants")
      .select("name, name_pending, name_guessed_from, business_profile")
      .eq("id", tenantId)
      .single(),
    db
      .from("kb_entries")
      .select("id, title, content, found_kind, found_source, needs_check")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: true })
      .limit(200),
  ]);
  const profile = tenant?.business_profile ?? "";
  const kind = customKindFromProfile(profile) || kindFromProfile(profile)?.label || null;
  const named = !!tenant && !tenant.name_pending;
  return {
    business: {
      name: named ? tenant.name : null,
      kind: kind ? kind.toLowerCase() : null,
      from: named ? nameTag(tenant.name_guessed_from, platformLabel) : null,
    },
    facts: knowFactsOf((kb ?? []) as KbRow[]),
  };
}
