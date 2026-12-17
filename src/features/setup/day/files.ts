import "server-only";
import { randomUUID } from "node:crypto";
import { sniffPictureType } from "@/lib/pictures";
import type { ServiceClient } from "@/lib/supabase/service";
import { CSV_TYPE, EXCEL_TYPE, OLD_OFFICE_TYPE, PDF_TYPE, WORD_TYPE } from "./day";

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
  [WORD_TYPE]: "docx",
  [EXCEL_TYPE]: "xlsx",
  [CSV_TYPE]: "csv",
};
/** A .docx or .xlsx is a zip; which one shows once it's open (office.ts). */
export const ZIP_TYPE = "application/zip";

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

/** What the bytes really are, whatever the browser said (a CSV has no mark of its own). Pure. */
export function sniffType(bytes: Uint8Array): string | null {
  const picture = sniffPictureType(bytes);
  if (picture) return picture;
  const starts = (...mark: number[]) => mark.every((b, i) => bytes[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return PDF_TYPE;
  if (starts(0x50, 0x4b, 0x03, 0x04)) return ZIP_TYPE;
  // Also what Office makes of a file with a password.
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) return OLD_OFFICE_TYPE;
  return null;
}

/** A file's bytes and real type, or null (never uploaded, or something else inside). */
export async function readFile(
  db: ServiceClient,
  path: string,
): Promise<{ bytes: Uint8Array; type: string } | null> {
  const { data, error } = await db.storage.from(DAY_FILES_BUCKET).download(path);
  if (error || !data) return null;
  const bytes = new Uint8Array(await data.arrayBuffer());
  const type = sniffType(bytes) ?? (path.endsWith(`.${EXT[CSV_TYPE]}`) ? CSV_TYPE : null);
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
  const { data, error } = await db.storage.from(DAY_FILES_BUCKET).list(tenantId, { limit: 1000 });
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
