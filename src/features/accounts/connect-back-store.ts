import "server-only";
import * as Sentry from "@sentry/nextjs";
import type { ServiceClient } from "@/lib/supabase/service";
import type { ReturnVia } from "./connect-back";

/** The return page counts a try as this one when it started in the last hour. */
const TRY_WINDOW_MS = 60 * 60_000;

/**
 * Saves how the owner got back to Waggle on their latest try for this platform (board "Back from
 * Instagram on a phone", 14 Dec): only the first answer counts, and a later "signed in here" or
 * "switched" replaces "signed out". Ids only (rule 10). Never throws: the return goes on anyway.
 */
export async function recordReturnVia(
  db: ServiceClient,
  input: { userId: string; platform: string; via: ReturnVia; now?: Date },
): Promise<void> {
  try {
    const since = new Date((input.now ?? new Date()).getTime() - TRY_WINDOW_MS).toISOString();
    const { data } = await db
      .from("connect_attempts")
      .select("id, return_via")
      .eq("user_id", input.userId)
      .eq("platform", input.platform)
      .gte("started_at", since)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data) return;
    if (data.return_via && data.return_via !== "signed_out") return;
    await db.from("connect_attempts").update({ return_via: input.via }).eq("id", data.id);
  } catch (e) {
    Sentry.captureException(e, { extra: { step: "connect_back_record" } });
  }
}

/**
 * Whether this login's latest try for the platform, started after the link was made, has its
 * account (decision 2: the one-time sign-in works only after the account arrived).
 */
export async function accountArrived(
  db: ServiceClient,
  input: { userId: string; platform: string; since: string },
): Promise<boolean> {
  const { data, error } = await db
    .from("connect_attempts")
    .select("outcome")
    .eq("user_id", input.userId)
    .eq("platform", input.platform)
    .gte("started_at", new Date(Date.parse(input.since) - 60_000).toISOString())
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`connect try read failed: ${error.message}`);
  return data?.outcome === "connected";
}
