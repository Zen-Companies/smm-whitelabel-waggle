import "server-only";
import { cache } from "react";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { isSignupMode, type SignupMode } from "./access";

// Staff → Switches: "New sign-ups start on: Solo free month (card) / Free (as before)" (no Free
// plan, approved 30 Nov). One row in signup_settings; every flip kept in signup_settings_changes.
// The database reads it too: each new organization takes its Free plan (or not) from it, once.

/** What new sign-ups start on. Unreadable: Free (the default again since 1 Dec, Free is back). */
export async function loadSignupMode(db: ServiceClient): Promise<SignupMode> {
  const { data } = await db
    .from("signup_settings")
    .select("new_signups")
    .eq("id", true)
    .maybeSingle();
  return isSignupMode(data?.new_signups) ? data.new_signups : "free";
}

/** Once per request (sign-up's page reads it in a few places). */
export const signupModeNow = cache(() => loadSignupMode(getServiceClient()));

/** Flips the switch and keeps who did it. Returns whether anything changed. */
export async function saveSignupMode(
  db: ServiceClient,
  mode: SignupMode,
  actorId: string,
): Promise<{ changed: boolean }> {
  const before = await loadSignupMode(db);
  if (before === mode) return { changed: false };
  const { error } = await db.from("signup_settings").upsert(
    {
      id: true,
      new_signups: mode,
      updated_at: new Date().toISOString(),
      updated_by: actorId,
    },
    { onConflict: "id" },
  );
  if (error) throw new Error(`billing: saving the sign-up switch failed: ${error.message}`);
  const { error: logError } = await db
    .from("signup_settings_changes")
    .insert({ changed_by: actorId, before, after: mode });
  if (logError) throw new Error(`billing: keeping the switch change failed: ${logError.message}`);
  return { changed: true };
}
