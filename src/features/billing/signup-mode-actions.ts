"use server";

import { revalidatePath } from "next/cache";
import { hasPermission } from "@/features/staff";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { isSignupMode } from "./access";
import { saveSignupMode } from "./signup-mode";

export type SignupModeState = { error?: string; saved?: string };

/**
 * Staff → Switches: what new sign-ups start on (no Free plan, 30 Nov). Only staff who manage
 * switches; every flip kept with who did it (signup_settings_changes). Organizations already made
 * keep what they started on.
 */
export async function saveNewSignupMode(
  _prev: SignupModeState,
  formData: FormData,
): Promise<SignupModeState> {
  if (!(await hasPermission("flags.manage"))) return { error: "Not available." };
  const mode = formData.get("mode");
  if (!isSignupMode(mode)) return { error: "Pick one of the choices." };
  const user = await getCurrentUser();
  try {
    const { changed } = await saveSignupMode(getServiceClient(), mode, user.id);
    if (!changed) return { saved: "Nothing changed." };
  } catch {
    return { error: "Couldn't save. Please try again." };
  }
  revalidatePath("/admin/switches");
  return {
    saved:
      mode === "trial"
        ? "Saved: new sign-ups start on Solo's free month, with a card."
        : "Saved: new sign-ups start on Free, as before.",
  };
}
