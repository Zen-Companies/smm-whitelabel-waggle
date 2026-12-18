import "server-only";
import * as Sentry from "@sentry/nextjs";
import { reconcileConnectedAccounts } from "@/features/accounts";
import { loadCatchUpProgress } from "@/features/catch-up";
import { loadReadingHold } from "@/features/knowledge-base";
import { getSocialProvider } from "@/lib/social";
import type { ServiceClient } from "@/lib/supabase/service";
import { loadSetupConnected } from "./setup-data";

// What setup's screens ask every few seconds. The caller checks the role first.

/**
 * The read so far, or null when the brand has none. Onboarding P1 (11 Dec): with knowStamp, where
 * the Google listing and website stand, so the reading screen fetches its questions again as soon
 * as one moves. With hold (11 Dec): whether the reading screen, once the read is done, still waits
 * for the Google search (listing-hold.ts). A failure there only leaves it out (null, go).
 */
export async function loadReadingProgress(db: ServiceClient, tenantId: string) {
  const progress = await loadCatchUpProgress(db, tenantId);
  if (!progress) return null;
  // The hold is measured from the read's ready_at on the server, as the page's render does.
  const know = await loadReadingHold(db, tenantId, progress.readyAt ?? null).catch(
    (error: unknown) => {
      Sentry.captureException(error, { extra: { tenantId, step: "know_stamp" } });
      return null;
    },
  );
  return { ...progress, knowStamp: know?.knowStamp ?? null, hold: know?.hold ?? ("go" as const) };
}

/**
 * Whether the brand is ready for step 2 (an account connected and, if Waggle reads it, its read
 * started). `reconcile`: with no account still, asks Zernio in case the webhook got lost, at most
 * once every 15 s per brand (reconcileConnectedAccounts).
 */
export async function loadConnecting(
  db: ServiceClient,
  tenantId: string,
  { reconcile }: { reconcile: boolean },
): Promise<{ connected: boolean }> {
  const state = await loadSetupConnected(db, tenantId);
  if (state.connected || !reconcile) return { connected: state.ready };
  try {
    if (await reconcileConnectedAccounts({ db, social: getSocialProvider }, tenantId)) {
      return { connected: (await loadSetupConnected(db, tenantId)).ready };
    }
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId } });
  }
  return { connected: state.ready };
}
