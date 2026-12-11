import { cookies } from "next/headers";
import Link from "next/link";
import { loadToCheck } from "@/features/ai-setup";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { loadVoiceProfile } from "@/lib/voice";
import { chooseTeachWay } from "./ai-actions";
import { aiCardHideCookie } from "./ai-card-hide";
import { AiMarks } from "./ai-choice";
import { AiTeachCard } from "./ai-teach-card";
import { VoiceEditor } from "./voice-editor";

// Teach Waggle → Business info (Set up with your AI, approved 30 Nov): the owner's voice (tone and
// example replies), editable later, and a line when an AI wrote things still waiting to be
// checked. Owners and admins only. With QUIET_PATH_ENABLED (Walter's combined onboarding, whose
// order stays as it is), this is also the way in: "Set up with your AI" (9 Dec) opens Connect your
// AI, and what it writes waits here to be checked. 10 Dec (board RAiCard): ✕ hides it for a day,
// the marks sit in the button, and a line opens the copy-a-prompt way without connecting.

export async function VoiceCardTeach() {
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, "brand.settings")) return null;
  const db = getServiceClient();
  const hideCookie = aiCardHideCookie(tenant.id);
  const [voice, toCheck, jar] = await Promise.all([
    loadVoiceProfile(db, tenant.id),
    loadToCheck(db, tenant.id),
    cookies(),
  ]);
  // ✕ on the card hides it for a day (board RAiCard, approved 10 Dec).
  const hidden = jar.has(hideCookie);
  return (
    <div className="flex flex-col gap-3">
      {quietPathEnabled() && !hidden && (
        <AiTeachCard action={chooseTeachWay} cookieName={hideCookie} marks={<AiMarks small />} />
      )}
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
