"use server";

import * as Sentry from "@sentry/nextjs";
import { getTenantFor } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";
import { PHOTO_MAX_BYTES } from "../first-post";
import { PAGE_PHOTO_FAILED } from "../page-photo";
import { readFile } from "./files";
import { loadApprovedPost } from "./store";

/**
 * Screen 8 (17 Dec): the approved post's photo, copied from our private storage to where posts are
 * sent from, like a photo picked from the page. Only now, after connecting: before that nothing of
 * the day leaves Waggle. The browser names nothing; the business's own approved post says which.
 */
export async function copyDayPhoto(): Promise<{ url: string } | { error: string }> {
  const tenant = await getTenantFor("posts.write");
  if (!tenant) return { error: PAGE_PHOTO_FAILED };
  const db = getServiceClient();
  try {
    const post = await loadApprovedPost(db, tenant.id);
    const file = post?.photoPath ? await readFile(db, post.photoPath) : null;
    if (!file || !file.type.startsWith("image/") || file.bytes.length > PHOTO_MAX_BYTES) {
      return { error: PAGE_PHOTO_FAILED };
    }
    const { publicUrl } = await getSocialProvider().uploadMedia({
      filename: `photo.${file.type === "image/jpeg" ? "jpg" : file.type.slice("image/".length)}`,
      contentType: file.type,
      bytes: file.bytes,
      signal: AbortSignal.timeout(30_000),
    });
    await writeAudit(db, {
      tenantId: tenant.id,
      action: "first_post_photo_copied",
      actor: tenant.userId,
      details: { from: "day" },
    });
    return { url: publicUrl };
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "day_photo_copy" } });
    return { error: PAGE_PHOTO_FAILED };
  }
}
