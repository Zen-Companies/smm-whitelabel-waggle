"use server";

import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { afterFactsChanged, factsBefore } from "@/features/automations/server";
import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { writeAudit } from "@/lib/audit";
import {
  checkPicture,
  PICTURE_ERRORS,
  pictureUrl,
  removePicture,
  sniffPictureType,
  storePicture,
} from "@/lib/pictures";
import { getServiceClient } from "@/lib/supabase/service";

// The menu photo (Teach redesign part 3, decision 6b of 10 Dec): the menu can be a link or a
// photo. One photo per brand, saved in Business info as the Menu, in the public "pictures" bucket
// (Zernio's dmMedia needs a public URL Meta can download), under a new unguessable path each
// time. Automations that send it follow a replace or a remove at once (decision 13). Owners and
// admins only; audited (ids only).

export type MenuPhotoResult = { url?: string | null; error?: string };

/** "Add a menu photo" / "Replace photo": the browser sends it already made smaller (JPEG). */
export async function saveMenuPhoto(formData: FormData): Promise<MenuPhotoResult> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  const file = formData.get("photo");
  if (!(file instanceof File)) return { error: PICTURE_ERRORS.empty };
  const problem = checkPicture(file);
  if (problem) return { error: PICTURE_ERRORS[problem] };
  return change(tenant, file);
}

/** "Remove": the automations that send it are switched off (their cards say why). */
export async function removeMenuPhoto(): Promise<MenuPhotoResult> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return { error: NOT_ALLOWED };
  return change(tenant, null);
}

async function change(
  tenant: { id: string; zernioProfileId: string | null; userId: string },
  file: File | null,
): Promise<MenuPhotoResult> {
  const db = getServiceClient();
  const [{ data: before }, facts] = await Promise.all([
    db.from("tenants").select("menu_photo_path").eq("id", tenant.id).single(),
    factsBefore(db, tenant.id),
  ]);
  let path: string | null = null;
  if (file) {
    const bytes = await file.arrayBuffer();
    // Public, and sent in DMs: only a real picture, stored as what its bytes are.
    const type = sniffPictureType(bytes);
    if (!type) return { error: PICTURE_ERRORS.type };
    try {
      path = await storePicture(db, `menus/${tenant.id}`, { type, bytes });
    } catch (e) {
      Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "saveMenuPhoto" } });
      return { error: PICTURE_ERRORS.failed };
    }
  }
  const { error } = await db.from("tenants").update({ menu_photo_path: path }).eq("id", tenant.id);
  if (error) return { error: file ? PICTURE_ERRORS.failed : "Couldn't remove it. Try again." };
  await writeAudit(db, {
    tenantId: tenant.id,
    action: path
      ? before?.menu_photo_path
        ? "menu_photo_replaced"
        : "menu_photo_added"
      : "menu_photo_removed",
    actor: tenant.userId,
  });
  // The old file goes once the automations hold the new one (they're updated first). Only then
  // (staging QA, 10 Dec): one Zernio didn't update still sends the old file's address.
  const synced = await afterFactsChanged(db, tenant, facts);
  if (!synced.failed) await removePicture(db, before?.menu_photo_path);
  revalidatePath("/teach/business-info");
  revalidatePath("/teach/automations", "layout");
  return { url: pictureUrl(path) };
}
