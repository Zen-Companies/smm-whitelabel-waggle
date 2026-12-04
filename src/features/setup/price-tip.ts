import "server-only";
import { getServiceClient } from "@/lib/supabase/service";
import { priceAsks, priceTip } from "./dms-path";
import { loadWhatIKnow } from "./what-i-know";

// Combined onboarding, part 2 (approved 5 Dec): Walter's Today tip "Teach Waggle your prices",
// shown when customers asked about price in the last 30 days and Waggle has no prices saved.
// The messages are matched on the server only (never logged).

const MONTH_MS = 30 * 86_400_000;

export async function loadPriceTip(tenantId: string, now: Date): Promise<string | null> {
  const db = getServiceClient();
  const [{ data }, know] = await Promise.all([
    db
      .from("inbound_items")
      .select("text")
      .eq("tenant_id", tenantId)
      .in("kind", ["dm", "comment"])
      .gte("received_at", new Date(now.getTime() - MONTH_MS).toISOString())
      .order("received_at", { ascending: false })
      .limit(300),
    loadWhatIKnow(db, tenantId),
  ]);
  const known = !!know.facts.find((f) => f.field === "price")?.value;
  return priceTip(priceAsks((data ?? []).map((r) => r.text)), known);
}
