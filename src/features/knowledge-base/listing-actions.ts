"use server";

import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { afterFactsChanged, factsBefore } from "@/features/automations/server";
import { redraftAfterAnswerChange } from "@/features/catch-up";
import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { getLlmClientOrNull } from "@/lib/llm";
import { getPlacesClient } from "@/lib/places";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";
import { getFetchDeps } from "@/lib/web-read";
import { embedEntry } from "./embeddings";
import { KB_CONTENT_MAX } from "./limits";
import { answerListing, checkGoogleFact, searchListingAgain } from "./listing-run";
import { addWebsite, declineWebsite, readPendingWebsites } from "./website-run";

// Know the business faster (board RKnowFaster): the owner's answers on the reading screen and
// Business info's Google facts. Owners and Admins (brand.settings); zod on every input; each
// answer is audited (listing-run.ts / website-run.ts). No toasts: the screen answers in place.

export type ListingActionResult = { ok: true } | { ok: false; error: string };

const FAILED = "Couldn't save. Try again.";

/** Reads a website right after the answer, so it fills in during the read (the job is a backstop). */
function readWebsiteLater(tenantId: string) {
  after(async () => {
    try {
      await readPendingWebsites(
        { db: getServiceClient(), llm: getLlmClientOrNull(), fetch: getFetchDeps() },
        { tenantId, limit: 1 },
      );
    } catch (error) {
      Sentry.captureException(error, { extra: { tenantId, step: "website" } });
    }
  });
}

const answerSchema = z.discriminatedUnion("answer", [
  z.object({ answer: z.literal("yes"), placeId: z.string().regex(/^[A-Za-z0-9_-]{1,300}$/) }),
  z.object({ answer: z.enum(["not_me", "none_of_these", "not_on_google"]) }),
]);

export async function answerListingAction(input: unknown): Promise<ListingActionResult> {
  const parsed = answerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: FAILED };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { ok: false, error: NOT_ALLOWED };
  const r = await answerListing(getServiceClient(), {
    tenantId: tenant.id,
    userId: tenant.userId,
    ...parsed.data,
  }).catch((e: unknown) => {
    Sentry.captureException(e, { extra: { tenantId: tenant.id } });
    return { ok: false as const };
  });
  if (!r.ok) return { ok: false, error: FAILED };
  if (r.websiteFromGoogle) readWebsiteLater(tenant.id);
  revalidatePath("/setup");
  return { ok: true };
}

const againSchema = z.object({
  name: z.string().trim().min(1).max(120),
  city: z.string().trim().max(80),
});

export async function searchAgainAction(
  input: unknown,
): Promise<{ ok: true; found: boolean } | { ok: false; error: string }> {
  const parsed = againSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Add your business name." };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { ok: false, error: NOT_ALLOWED };
  try {
    const { result } = await searchListingAgain(
      { db: getServiceClient(), places: getPlacesClient(), social: getSocialProvider },
      { tenantId: tenant.id, userId: tenant.userId, ...parsed.data },
    );
    revalidatePath("/setup");
    return { ok: true, found: result === "asking" };
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "search_again" } });
    return { ok: false, error: "Couldn't search. Try again." };
  }
}

const websiteSchema = z.object({ url: z.string().trim().min(1).max(500) });

export async function addWebsiteAction(input: unknown): Promise<ListingActionResult> {
  const parsed = websiteSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "Add the address of your website or link in bio." };
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { ok: false, error: NOT_ALLOWED };
  const r = await addWebsite(getServiceClient(), {
    tenantId: tenant.id,
    userId: tenant.userId,
    url: parsed.data.url,
  });
  if (!r.ok) {
    if (r.limit) {
      return {
        ok: false,
        error: "Waggle reads up to 5 addresses per business. Add the rest in Business info.",
      };
    }
    return { ok: false, error: "Waggle can't open that address. Check it and try again." };
  }
  readWebsiteLater(tenant.id);
  revalidatePath("/setup");
  return { ok: true };
}

export async function noWebsiteAction(): Promise<ListingActionResult> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { ok: false, error: NOT_ALLOWED };
  await declineWebsite(getServiceClient(), { tenantId: tenant.id, userId: tenant.userId });
  revalidatePath("/setup");
  return { ok: true };
}

const googleFactSchema = z.object({
  key: z.enum(["hours", "address", "phone", "service"]),
  content: z.string().trim().min(1).max(KB_CONTENT_MAX).optional(),
});

/**
 * Business info: Mark as checked, or Save after editing, on a Google fact. It becomes the owner's
 * own topic (checked) and opens in place of the Google one.
 */
export async function checkGoogleFactAction(formData: FormData): Promise<void> {
  const parsed = googleFactSchema.safeParse({
    key: formData.get("key"),
    content: formData.get("content") ?? undefined,
  });
  if (!parsed.success) return;
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return;
  const db = getServiceClient();
  const facts = await factsBefore(db, tenant.id);
  const saved = await checkGoogleFact(db, {
    tenantId: tenant.id,
    userId: tenant.userId,
    key: parsed.data.key,
    content: parsed.data.content,
  });
  if (!saved) {
    revalidatePath("/teach/business-info");
    return;
  }
  after(async () => {
    const llm = getLlmClientOrNull();
    try {
      if (llm) await embedEntry({ db: getServiceClient(), llm }, saved.kbEntryId);
      await redraftAfterAnswerChange(getServiceClient(), {
        tenantId: tenant.id,
        kbEntryId: saved.kbEntryId,
        actor: tenant.userId,
      });
    } catch (error) {
      Sentry.captureException(error, { extra: { kbEntryId: saved.kbEntryId } });
    }
  });
  await afterFactsChanged(db, tenant, facts);
  revalidatePath("/teach/business-info");
  revalidatePath("/teach");
  redirect(`/teach/business-info?topic=${saved.kbEntryId}`);
}
