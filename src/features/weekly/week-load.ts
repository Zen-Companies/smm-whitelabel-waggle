import "server-only";
import { getServiceClient } from "@/lib/supabase/service";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { loadWeekCard } from "./data";
import { weekView } from "./week-view";

/** Your week for a brand, laid out (weekView): the website's card and the phone app's. */
export async function loadWeekView(
  tenantId: string,
  gaps: readonly { text: string; times: number }[],
) {
  const [data, zone] = await Promise.all([
    loadWeekCard(getServiceClient(), tenantId, new Date()),
    viewerTimeZone(),
  ]);
  return weekView(data, zone, gaps);
}
