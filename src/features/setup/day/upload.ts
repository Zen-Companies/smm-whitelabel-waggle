"use client";

import { getBrowserSupabase } from "@/lib/supabase/browser";
import { addFiles, filesUploaded, type AddFilesResult } from "./actions";
import { filesProblem, fileTypeOf, PHOTO_TYPES } from "./day";

// Your day with Waggle (approved 17 Dec): files go from the browser straight to private storage
// with one-time links, so their size never meets our server's 4.5 MB request limit.

const BUCKET = "day-files";
/** Phone photos are made smaller first: quicker to send and read, still sharp for a post. */
const SIDE_MAX = 2048;
const SMALL_ENOUGH = 1.5 * 1024 * 1024;

async function smaller(file: File): Promise<File> {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return file;
  try {
    const image = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, SIDE_MAX / Math.max(image.width, image.height));
    if (scale === 1 && file.size <= SMALL_ENOUGH) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#fff"; // A see-through PNG becomes white, not black.
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.86));
    return blob && blob.size < file.size
      ? new File([blob], file.name, { type: "image/jpeg" })
      : file;
  } catch {
    return file;
  }
}

export type UploadResult = { ok: true; id: string } | Exclude<AddFilesResult, { ok: true }>;

/**
 * The same file under the type Waggle goes by: storage checks the type the file carries, and
 * browsers name a .csv or a .docx differently from one computer to the next.
 */
const typed = (file: File) => {
  const type = fileTypeOf(file)?.type ?? "";
  return type === file.type ? file : new File([file], file.name, { type });
};

/** Adds photos or one file: saved, uploaded, then read. `onAdded` runs once it's in the list. */
export async function uploadThing(
  kind: "photos" | "file",
  picked: readonly File[],
  onAdded: (id: string, files: readonly File[]) => void,
): Promise<UploadResult> {
  const known = picked.map(typed);
  const files = kind === "photos" ? await Promise.all(known.map(smaller)) : known;
  const problem = filesProblem(kind, files, 0);
  if (problem) return { ok: false, reason: problem };
  const added = await addFiles({
    kind,
    files: files.map((f) => ({ name: f.name, type: f.type, size: f.size })),
  });
  if (!added.ok) return added;
  onAdded(added.id, files);
  // An old .doc or .xls: on the list as one that can't be read, nothing to send.
  if (!added.uploads.length) return { ok: true, id: added.id };
  const storage = getBrowserSupabase().storage.from(BUCKET);
  // One that doesn't arrive doesn't stop the others: the read says what it couldn't read.
  await Promise.allSettled(
    added.uploads.map((u, i) =>
      storage.uploadToSignedUrl(u.path, u.token, files[i]!, { contentType: files[i]!.type }),
    ),
  );
  await filesUploaded(added.id);
  return { ok: true, id: added.id };
}
