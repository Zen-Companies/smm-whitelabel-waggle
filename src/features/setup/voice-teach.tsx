import Link from "next/link";
import { loadToCheck } from "@/features/ai-setup";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import { loadVoiceProfile } from "@/lib/voice";
import { VoiceEditor } from "./voice-editor";

// Teach Waggle → Business info (Set up with your AI, approved 30 Nov): the owner's voice (tone and
// example replies), editable later, and a line when an AI wrote things still waiting to be
// checked. Owners and admins only.

export async function VoiceCardTeach() {
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, "brand.settings")) return null;
  const db = getServiceClient();
  const [voice, toCheck] = await Promise.all([
    loadVoiceProfile(db, tenant.id),
    loadToCheck(db, tenant.id),
  ]);
  return (
    <div className="flex flex-col gap-3">
      {toCheck.length > 0 && (
        <p className="border-honey-border bg-honey-tint flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-[14px]">
          <span className="min-w-[200px]">
            Your AI wrote {toCheck.length} {toCheck.length === 1 ? "thing" : "things"} for Waggle.
            Nothing is used until you check it.
          </span>
          <Link href="/setup?screen=ai-review" className="action-link">
            Check them →
          </Link>
        </p>
      )}
      <VoiceEditor initial={voice} />
    </div>
  );
}
