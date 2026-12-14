"use server";

import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { getSocialProvider } from "@/lib/social";
import { SocialProviderError } from "@/lib/social/types";
import { getServiceClient } from "@/lib/supabase/service";
import { applyListingChange, googleAccounts, loadListingNow } from "./apply";
import { changeFromForm, describeChange, listingChangeSchema, problemsWith } from "./edits";

// Settings → Google listing (T88). Every edit is two steps on one action: "review" turns the
// form into one change and returns it in plain words against the listing as it is now; "send"
// (the owner's confirm, in place) checks it again and sends it to Google, with an audit row.

export type ListingState = {
  error?: string;
  /** Plain-words lines for the owner to confirm, and the change to send (JSON). */
  review?: string[];
  change?: string;
  done?: string[];
};

const SECTION = "/settings/google";
const PHOTO_TYPES = ["image/jpeg", "image/png"] as const;
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

async function target(f: FormData) {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return null;
  const accounts = await googleAccounts(getServiceClient(), tenant.id);
  const account = accounts.find((a) => a.id === f.get("accountId"));
  return account ? { tenant, account } : null;
}

function providerError(error: unknown, tenantId: string): ListingState {
  Sentry.captureException(error, { extra: { tenantId, step: "googleListing" } });
  return {
    error:
      error instanceof SocialProviderError && error.details.status === 403
        ? "Google didn't allow this change for this listing."
        : "Google couldn't be reached right now. Try again in a moment.",
  };
}

export async function listingChangeAction(_prev: ListingState, f: FormData): Promise<ListingState> {
  const t = await target(f);
  if (!t) return { error: NOT_ALLOWED };
  const social = getSocialProvider();
  const accountId = t.account.zernioAccountId;

  if (f.get("step") === "send") {
    let change;
    let approved: string[];
    try {
      change = listingChangeSchema.parse(JSON.parse(String(f.get("change") ?? "")));
      approved = z.array(z.string()).parse(JSON.parse(String(f.get("review") ?? "")));
    } catch {
      return { error: "Reload the page and try again." };
    }
    try {
      const r = await applyListingChange(
        { db: getServiceClient(), social },
        {
          tenantId: t.tenant.id,
          account: t.account,
          change,
          actor: t.tenant.userId,
          approved,
          signal: AbortSignal.timeout(30_000),
        },
      );
      if (!r.ok) {
        return {
          error:
            r.error === "nothing_to_change"
              ? "The listing already looks like this."
              : r.error === "changed"
                ? "The listing changed in Google since you reviewed this. Review it again."
                : r.problems.join(" "),
        };
      }
      revalidatePath(SECTION);
      return { done: r.lines };
    } catch (error) {
      return providerError(error, t.tenant.id);
    }
  }

  try {
    const now = await loadListingNow(social, accountId, AbortSignal.timeout(20_000), {
      strict: true,
    });
    const parsed = changeFromForm(f, now);
    if (!parsed.ok) return { error: parsed.error };
    const problems = problemsWith(parsed.value, now);
    if (problems.length) return { error: problems.join(" ") };
    const review = describeChange(parsed.value, now);
    if (!review.length) return { error: "Nothing changed." };
    return { review, change: JSON.stringify(parsed.value) };
  } catch (error) {
    return providerError(error, t.tenant.id);
  }
}

const photoMeta = z.object({
  type: z.enum(PHOTO_TYPES),
  size: z.number().int().positive().max(PHOTO_MAX_BYTES),
});

/**
 * An upload link for one listing photo: the browser PUTs the file straight to storage (like a
 * post's video, T63) and Google fetches it from the public link when the owner confirms.
 */
export async function preparePhotoUpload(
  meta: z.infer<typeof photoMeta>,
): Promise<{ uploadUrl: string; publicUrl: string } | { error: string }> {
  const parsed = photoMeta.safeParse(meta);
  if (!parsed.success) return { error: "Use a JPEG or PNG photo under 5 MB." };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  try {
    return await getSocialProvider().presignMedia({
      filename: `listing-photo.${parsed.data.type === "image/png" ? "png" : "jpg"}`,
      contentType: parsed.data.type,
      size: parsed.data.size,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "presignListingPhoto" } });
    return { error: "The photo couldn't be uploaded. Try again." };
  }
}
