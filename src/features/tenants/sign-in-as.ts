import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import type { ServiceClient } from "@/lib/supabase/service";
import { setupTenantForUser } from "./server";

/**
 * Signs this browser in as the login a one-time sign-in link belongs to (Fix 8, 4 Dec; shared with
 * the connect's return, 14 Dec): a magic-link token made on the server for its email and verified
 * at once, so Supabase sets the session cookies and its token never leaves the server. Only after
 * the link itself was used up. False when anything doesn't match (the browser is signed out again).
 */
export async function signInAsUser(db: ServiceClient, userId: string): Promise<boolean> {
  const { data: found } = await db.auth.admin.getUserById(userId);
  const email = found.user?.email;
  if (!email) return false;
  const { data: link, error: linkError } = await db.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  if (linkError || !link.properties?.hashed_token) return false;
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.verifyOtp({
    token_hash: link.properties.hashed_token,
    type: "magiclink",
  });
  if (error || !data.user || data.user.id !== userId) {
    await supabase.auth.signOut();
    return false;
  }
  await setupTenantForUser(data.user);
  return true;
}
