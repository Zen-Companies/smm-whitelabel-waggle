import * as Sentry from "@sentry/nextjs";
import { aiKeyOf, assistantsConnected, loadLiveState } from "@/features/ai-setup";
import { getTenantFor } from "@/features/tenants";
import { createServerSupabase } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";

// Set up with your AI (30 Nov): the setup page asks this every few seconds while the owner's AI
// connects and writes ("Waiting for Claude to connect…", then the live lines). Polling, not
// Realtime (hard rule 15). Owners and admins of the open brand only; counts and the AI's own
// answers, never customer text.

export async function GET(): Promise<Response> {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return Response.json({ error: "forbidden" }, { status: 403 });
  try {
    const db = getServiceClient();
    const reviewUrl = "/setup?screen=ai-review";
    const [{ names }, live] = await Promise.all([
      assistantsConnected(db, { userId: user.id, tenantId: tenant.id }),
      loadLiveState(db, tenant.id, reviewUrl),
    ]);
    const connected = [...new Set(names.map(aiKeyOf).filter((k) => k !== null))];
    return Response.json({ connected, anyConnected: names.length > 0, live }, { headers: noStore });
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id } });
    return Response.json({ error: "failed" }, { status: 500 });
  }
}

const noStore = { "Cache-Control": "no-store" };
