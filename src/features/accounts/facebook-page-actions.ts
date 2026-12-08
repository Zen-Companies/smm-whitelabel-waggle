"use server";

import * as Sentry from "@sentry/nextjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getTenantFor } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import { contextOf, pickedHref } from "./facebook-page";
import { clearPick, connectPickedPage, loadPickerPages, readPick } from "./facebook-page-server";

// "Connect this Page" on Waggle's own Facebook picker (approved 8 Dec).

export interface PickPageState {
  /** Said in place, under the Pages. `expired`: the sign-in is gone, start again. */
  error?: string;
  expired?: boolean;
}

const pageIdSchema = z.string().trim().min(1).max(100);

/** Words reused from the connect banner (connect-banner.ts). */
const COULDNT_CONNECT = "Couldn't connect Facebook. Please try again.";

export async function connectFacebookPage(
  _prev: PickPageState,
  formData: FormData,
): Promise<PickPageState> {
  const tenant = await getTenantFor("accounts.manage");
  if (!tenant) return { error: "Only Owners and Admins can connect accounts." };
  const pick = await readPick(tenant.id);
  if (!pick) return { expired: true };
  const pageId = pageIdSchema.safeParse(formData.get("pageId"));
  if (!pageId.success) return { error: "Pick a Page first." };
  const db = getServiceClient();

  let href: string;
  try {
    // Only a Page Facebook allowed, and not one on another business (decision 3).
    const { pages } = await loadPickerPages({ db }, tenant, pick);
    const page = pages.find((p) => p.id === pageId.data);
    if (!page) return { error: "Pick a Page first." };
    if (page.takenBy) return { error: `That Page is on ${page.takenBy}.` };
    const account = await connectPickedPage(
      { db },
      { tenantId: tenant.id, userId: tenant.userId, pick, pageId: page.id, auto: false },
    );
    href = pickedHref(
      contextOf(pick),
      {
        accountId: account.accountId,
        username: account.username,
        profileId: pick.profileId,
      },
      pick,
    );
  } catch (error) {
    // Ids only (rule 10): never the sign-in token.
    Sentry.captureException(error, { extra: { tenantId: tenant.id, platform: "facebook" } });
    return { error: COULDNT_CONNECT };
  }
  await clearPick();
  redirect(href);
}
