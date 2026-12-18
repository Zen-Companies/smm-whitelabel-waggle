import "server-only";
import { getServiceClient } from "@/lib/supabase/service";
import { startOfDayIn } from "@/lib/time/zone";
import { countdownRefreshAt, inboxCountdownLine } from "./dm-countdown";
import { loadOpenDms } from "./open-dms";

/**
 * The DM countdown above the Inbox list (Playbook round 2, 26 Nov) for a screen that shows it as
 * words: the line the Inbox shows to someone it doesn't offer a plan (never Worker Bee or Try
 * Solo), red or not, and when to ask again because its words change. Null with nothing closing,
 * or when it can't be read: it never blocks the Inbox.
 */
export async function loadInboxCountdownWords(
  tenantId: string,
  needsYou: readonly string[],
  timeZone: string,
) {
  const now = new Date();
  const dms = await loadOpenDms(getServiceClient(), tenantId, needsYou, now).catch((e: unknown) => {
    console.error("billing: inbox countdown failed", {
      tenantId,
      error: e instanceof Error ? e.message : "unknown",
    });
    return null;
  });
  if (!dms) return null;
  // The viewer's next midnight, in their own time zone (the browser's local day on the website).
  const today = startOfDayIn(now, timeZone);
  const endOfDay = startOfDayIn(new Date(today.getTime() + 36 * 3_600_000), timeZone);
  const line = inboxCountdownLine(dms, now, endOfDay, false);
  if (!line) return null;
  return { ...line, refreshAt: countdownRefreshAt(dms, now, endOfDay)?.toISOString() ?? null };
}
