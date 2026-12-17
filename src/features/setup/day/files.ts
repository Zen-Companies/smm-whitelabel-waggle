import "server-only";
import { randomUUID } from "node:crypto";
import { sniffPictureType } from "@/lib/pictures";
import type { ServiceClient } from "@/lib/supabase/service";
import { PDF_TYPE } from "./day";

// Your day with Waggle (approved 17 Dec): the files an owner shows Waggle. They go from the browser
// straight to the private day-files bucket with a one-time signed link (our server takes 4.5 MB at
// most), are read, then deleted. Photos of their work stay for the post. Only the server reads them.

export const DAY_FILES_BUCKET = "day-files";
/** How long a photo's link on the screen works. */
const LINK_SECONDS = 60 * 60;

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  [PDF_TYPE]: "pdf",
};

/** A path only the server chooses: never the owner's file name. */
export const newPath = (tenantId: string, type: string) =>
  `${tenantId}/${randomUUID()}.${EXT[type] ?? "bin"}`;

export async function signUploads(
  db: ServiceClient,
  paths: readonly string[],
): Promise<{ path: string; token: string }[]> {
  return Promise.all(
    paths.map(async (path) => {
      const { data, error } = await db.storage.from(DAY_FILES_BUCKET).createSignedUploadUrl(path);
      if (error) throw new Error(`day files: no upload link: ${error.message}`);
      return { path, token: data.token };
    }),
  );
}

/** What the bytes really are, whatever the browser said. Pure. */
export function sniffType(bytes: Uint8Array): string | null {
  const picture = sniffPictureType(bytes);
  if (picture) return picture;
  return String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-" ? PDF_TYPE : null;
}

/** A file's bytes and real type, or null (never uploaded, or something else inside). */
export async function readFile(
  db: ServiceClient,
  path: string,
): Promise<{ bytes: Uint8Array; type: string } | null> {
  const { data, error } = await db.storage.from(DAY_FILES_BUCKET).download(path);
  if (error || !data) return null;
  const bytes = new Uint8Array(await data.arrayBuffer());
  const type = sniffType(bytes);
  return type ? { bytes, type } : null;
}

/** Deletes files; a missing one is fine. Throws when storage refuses, so nothing stays unseen. */
export async function deleteFiles(db: ServiceClient, paths: readonly string[]): Promise<void> {
  if (!paths.length) return;
  const { error } = await db.storage.from(DAY_FILES_BUCKET).remove([...paths]);
  if (error) throw new Error(`day files: deleting failed: ${error.message}`);
}

/** Every file of a purged brand (T21): its rows go with the database trigger. */
export async function deleteTenantFiles(db: ServiceClient, tenantId: string): Promise<void> {
  const { data, error } = await db.storage
    .from(DAY_FILES_BUCKET)
    .list(tenantId, { limit: 1000 });
  if (error) throw new Error(`day files: listing failed: ${error.message}`);
  await deleteFiles(
    db,
    (data ?? []).map((f) => `${tenantId}/${f.name}`),
  );
}

/** Links to show photos with, by path. */
export async function photoLinks(
  db: ServiceClient,
  paths: readonly string[],
): Promise<Map<string, string>> {
  if (!paths.length) return new Map();
  const { data } = await db.storage
    .from(DAY_FILES_BUCKET)
    .createSignedUrls([...paths], LINK_SECONDS);
  return new Map(
    (data ?? []).flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl] as const] : [])),
  );
}
