import * as Sentry from "@sentry/nextjs";
import { loadCatchUpProgress } from "@/features/catch-up";
import { loadReadingHold } from "@/features/knowledge-base";
import { getTenantFor } from "@/features/tenants";
import { createServerSupabase } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";

// First connect (20 Nov): the reading screen asks this every 2 seconds. Signed-in users only;
// the brand is the one open in their session (getTenantFor reads it through RLS), so the service
// client only ever reads that brand's catch-up. 204 when the brand has no catch-up.
// Onboarding P1 (11 Dec): with knowStamp, where the Google listing and website stand, so the
// reading screen fetches its questions again as soon as one moves. With hold (11 Dec): whether the
// reading screen, once the read is done, still waits for the Google search (listing-hold.ts). A
// failure there only leaves it out (null, go); the poll itself never fails for it.

export async function GET(): Promise<Response> {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const tenant = await getTenantFor("inbox.read");
  if (!tenant) return Response.json({ error: "forbidden" }, { status: 403 });
  try {
    const db = getServiceClient();
    const progress = await loadCatchUpProgress(db, tenant.id);
    if (!progress) return new Response(null, { status: 204, headers: noStore });
    // The hold is measured from the read's ready_at on the server, as the page's render does.
    const know = await loadReadingHold(db, tenant.id, progress.readyAt ?? null).catch(
      (error: unknown) => {
        Sentry.captureException(error, { extra: { tenantId: tenant.id, step: "know_stamp" } });
        return null;
      },
    );
    return Response.json(
      { ...progress, knowStamp: know?.knowStamp ?? null, hold: know?.hold ?? "go" },
      { headers: noStore },
    );
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id } });
    return Response.json({ error: "failed" }, { status: 500 });
  }
}

const noStore = { "Cache-Control": "no-store" };
