import { writeAudit } from "@/lib/audit";
import type { SocialProvider } from "@/lib/social/types";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  bookLinkOf,
  describeChange,
  problemsWith,
  type ListingChange,
  type ListingNow,
} from "./edits";

// Google listing edits (T88): reading the listing, and sending one confirmed change to Google
// through SocialProvider (rule 1) with an audit row (rule 11). Used by Settings → Google listing
// and by the AI-assistant tools (features/mcp/tools/google-listing.ts).

export interface GoogleAccount {
  /** social_accounts.id */
  id: string;
  zernioAccountId: string;
  username: string | null;
}

/** The brand's connected Google Business Profile accounts (usually one). */
export async function googleAccounts(
  db: ServiceClient,
  tenantId: string,
): Promise<GoogleAccount[]> {
  const { data } = await db
    .from("social_accounts")
    .select("id, zernio_account_id, username")
    .eq("tenant_id", tenantId)
    .eq("platform", "googlebusiness")
    .eq("status", "active")
    .order("created_at");
  return (data ?? []).map((a) => ({
    id: a.id,
    zernioAccountId: a.zernio_account_id,
    username: a.username,
  }));
}

/**
 * Everything a change needs to describe and check itself. Reads only. For display a failed read
 * of photos, attributes or Book links shows as an empty list; `strict` (every review and send)
 * fails instead, so a change is never built or checked against a list that only looks empty
 * (review fix, 14 Dec: a second Book button, "That photo isn't on the listing").
 */
export async function loadListingNow(
  social: SocialProvider,
  accountId: string,
  signal?: AbortSignal,
  opts: { strict?: boolean } = {},
): Promise<ListingNow> {
  const soft = <T>(p: Promise<T[]>) => (opts.strict ? p : p.catch((): T[] => []));
  const [listing, photos, attributes, links] = await Promise.all([
    social.getGoogleListing({ accountId, signal }),
    soft(social.listGooglePhotos({ accountId, signal })),
    soft(social.getGoogleAttributes({ accountId, signal })),
    soft(social.listGoogleBookLinks({ accountId, signal })),
  ]);
  return { listing, photos, attributes, links };
}

/** Pure: the lines about to be sent are exactly the ones the owner approved. */
export function sameLines(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((l, i) => l === b[i]);
}

export type ApplyResult =
  | { ok: true; lines: string[] }
  | { ok: false; error: "nothing_to_change" | "invalid" | "changed"; problems: string[] };

/**
 * Sends one change the owner confirmed. Checks it again against the listing as it is now (the
 * listing may have changed in Google since the preview), then writes, then audits. `approved` is
 * the summary the owner said yes to: when the change now reads differently (someone edited the
 * listing in Google meanwhile, and services or holiday hours replace the whole list), nothing is
 * sent (review fix, 14 Dec).
 */
export async function applyListingChange(
  deps: { db: ServiceClient; social: SocialProvider },
  input: {
    tenantId: string;
    account: GoogleAccount;
    change: ListingChange;
    actor: string;
    approved: readonly string[];
    via?: Record<string, string | null>;
    signal?: AbortSignal;
  },
): Promise<ApplyResult> {
  const { social } = deps;
  const accountId = input.account.zernioAccountId;
  const now = await loadListingNow(social, accountId, input.signal, { strict: true });
  const problems = problemsWith(input.change, now);
  if (problems.length) return { ok: false, error: "invalid", problems };
  const lines = describeChange(input.change, now);
  if (!lines.length) return { ok: false, error: "nothing_to_change", problems: [] };
  if (!sameLines(lines, input.approved)) {
    return {
      ok: false,
      error: "changed",
      problems: ["The listing changed in Google since you reviewed this."],
    };
  }

  const c = input.change;
  const signal = input.signal;
  switch (c.kind) {
    case "hours":
      await social.updateGoogleHours({ accountId, hours: c.hours, signal });
      break;
    case "special_hours":
      await social.updateGoogleHours({ accountId, specialHours: c.specialHours, signal });
      break;
    case "services":
      await social.replaceGoogleServices({ accountId, services: c.services, signal });
      break;
    case "photo_add":
      await social.addGooglePhoto({
        accountId,
        url: c.url,
        category: c.category,
        description: c.description,
        signal,
      });
      break;
    case "photo_remove":
      await social.deleteGooglePhoto({ accountId, photoId: c.photoId, signal });
      break;
    case "attributes":
      await social.updateGoogleAttributes({ accountId, values: c.values, signal });
      break;
    case "book_link": {
      const current = bookLinkOf(now.links);
      if (!c.url) {
        if (current) await social.deleteGoogleBookLink({ accountId, name: current.name, signal });
      } else {
        await social.setGoogleBookLink({
          accountId,
          url: c.url,
          type: c.type,
          ...(current ? { name: current.name } : {}),
          signal,
        });
      }
      break;
    }
  }

  await writeAudit(deps.db, {
    tenantId: input.tenantId,
    action: "google_listing_changed",
    actor: input.actor,
    details: {
      accountId: input.account.id,
      part: c.kind,
      // The owner's own listing (hours, service names): not customer text (rule 10).
      changes: lines,
      ...(input.via ? { via: input.via } : {}),
    },
  });
  return { ok: true, lines };
}
