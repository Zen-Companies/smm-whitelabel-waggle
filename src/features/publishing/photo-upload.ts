import "server-only";
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { getSocialProvider } from "@/lib/social";
import { recordPlatformPause } from "@/lib/social/platform-pause";
import { isPlatformPaused } from "@/lib/social/zernio";
import { getServiceClient } from "@/lib/supabase/service";
import { POST_IMAGE_MAX_BYTES, POST_IMAGE_TYPES } from "./limits";
import { imageMaxBytesFor } from "./post-rules";

export const photoMetaSchema = z.object({
  type: z.enum(POST_IMAGE_TYPES),
  size: z.number().int().positive(),
  /** The post's platforms: the strictest one's size counts. */
  platforms: z.array(z.string().max(40)).max(30),
});

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;

/**
 * An upload link for one photo, as videos have (prepareVideoUpload): the phone app's endpoint takes
 * JSON only, so the website's uploadPostPhoto can't be used from there. Same checks.
 */
export async function preparePhotoUpload(
  meta: z.output<typeof photoMetaSchema>,
): Promise<{ uploadUrl: string; publicUrl: string } | { error: string }> {
  const max = imageMaxBytesFor(meta.platforms, POST_IMAGE_MAX_BYTES);
  if (meta.size > max) {
    return { error: `Use an image under ${Math.round(max / 100_000) / 10} MB.` };
  }
  const tenant = await getTenantFor("posts.write");
  if (!tenant) return { error: NOT_ALLOWED };
  try {
    return await getSocialProvider().presignMedia({
      filename: `photo.${EXT[meta.type]}`,
      contentType: meta.type,
      size: meta.size,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    if (isPlatformPaused(error)) {
      await recordPlatformPause(getServiceClient());
      return { error: "Posting is paused on our side right now. Try again later." };
    }
    Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "presignPhoto" } });
    return { error: "The photo couldn't be uploaded. Try again." };
  }
}
