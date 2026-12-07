import "server-only";
import type { SocialProvider } from "@/lib/social/types";
import { PHOTO_MAX_BYTES } from "./first-post";

// Step 2b's "From your page" (quiet accounts, approved 4 Dec): the photo picked from the page's
// recent posts is downloaded and uploaded as our own media, because the platform's links expire.
// Its link is never kept as the post's media. The link comes from listing the page's posts on the
// server, never from the browser.

const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export const PAGE_PHOTO_FAILED = "That photo couldn’t be copied. Pick another, or upload one.";

export async function copyPagePhoto(
  deps: { social: SocialProvider; fetch?: typeof fetch },
  input: { picture: string; signal?: AbortSignal },
): Promise<{ url: string } | { error: string }> {
  let link: URL;
  try {
    link = new URL(input.picture);
  } catch {
    return { error: PAGE_PHOTO_FAILED };
  }
  if (link.protocol !== "https:") return { error: PAGE_PHOTO_FAILED };
  const get = deps.fetch ?? fetch;
  const res = await get(link, { redirect: "follow", signal: input.signal }).catch(() => null);
  if (!res?.ok) return { error: PAGE_PHOTO_FAILED };
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const ext = TYPES[type];
  if (!ext) return { error: PAGE_PHOTO_FAILED };
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > PHOTO_MAX_BYTES)
    return { error: "That photo is over 5 MB. Upload a smaller one." };
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.length) return { error: PAGE_PHOTO_FAILED };
  if (bytes.length > PHOTO_MAX_BYTES) {
    return { error: "That photo is over 5 MB. Upload a smaller one." };
  }
  const { publicUrl } = await deps.social.uploadMedia({
    filename: `page-photo.${ext}`,
    contentType: type,
    bytes,
    signal: input.signal,
  });
  return { url: publicUrl };
}
