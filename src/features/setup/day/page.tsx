import { headers } from "next/headers";
import { detectInApp } from "@/features/auth";
import { loadPlatformStatuses } from "@/features/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { deviceOf } from "../connect-help";
import { isInAppBrowser } from "../first-connect";
import { InAppGate } from "../in-app-gate";
import { connectRows } from "../welcome-connect";
import { loadDayPage } from "./page-data";
import { DayView } from "./view";

/**
 * Your day with Waggle (approved 17 Dec) on /connect/try, from "Not ready to connect? See your day
 * with Waggle ›": the same things and the same day as last time. Only before any account is
 * connected (the card's rule): after that the day's post is waiting in setup.
 */
export async function DayPage() {
  const [{ initial, ai }, h, statuses] = await Promise.all([
    loadDayPage(),
    headers(),
    loadPlatformStatuses(getServiceClient()),
  ]);
  const ua = h.get("user-agent");
  const inApp = isInAppBrowser(ua);
  // By the time a place is tapped the business has been made (Add makes it).
  const { main, more } = connectRows({ statuses, inApp, hasBrand: true });
  return (
    <DayView
      initial={initial}
      places={main}
      morePlaces={more}
      canTalk={!detectInApp(ua)}
      ai={ai}
      gate={inApp ? <InAppGate app={inApp} device={deviceOf(ua)} /> : null}
    />
  );
}
