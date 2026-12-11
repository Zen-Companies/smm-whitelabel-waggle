import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { createServerSupabase } from "@/lib/supabase/server";
import type { PausePlace } from "./pause-choices";
import { PauseForm } from "./pause-form";

/**
 * The pause, read and shown in one go, for a page that doesn't read the switches itself (the
 * Automations page, board "RAutomationsPage", 11 Dec). One state, two places: Teach → Overview
 * shows the same choices. Owners and admins only; nothing for anyone else.
 */
export async function PauseControl({ place }: { place: PausePlace }) {
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, "brand.settings")) return null;
  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("tenants")
    .select("replies_paused, automations_paused")
    .eq("id", tenant.id)
    .single();
  return (
    <PauseForm
      place={place}
      paused={data?.replies_paused ?? false}
      automationsPaused={data?.automations_paused ?? false}
    />
  );
}
