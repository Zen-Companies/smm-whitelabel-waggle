import Link from "next/link";
import { loadToCheck } from "@/features/ai-setup";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { loadVoiceProfile } from "@/lib/voice";
import { chooseTeachWay } from "./ai-actions";
import { AiMarks } from "./ai-choice";
import { VoiceEditor } from "./voice-editor";

// Teach Waggle → Business info (Set up with your AI, approved 30 Nov): the owner's voice (tone and
// example replies), editable later, and a line when an AI wrote things still waiting to be
// checked. Owners and admins only. With QUIET_PATH_ENABLED (Walter's combined onboarding, whose
// order stays as it is), this is also the way in: "Set up with your AI" (9 Dec) opens Connect your
// AI, and what it writes waits here to be checked.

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
      {quietPathEnabled() && (
        <form
          action={chooseTeachWay}
          className="card flex flex-wrap items-center justify-between gap-3 p-4"
        >
          <input type="hidden" name="from" value="teach" />
          <div className="flex min-w-[200px] flex-1 flex-col gap-1.5">
            <AiMarks />
            <h2 className="font-display text-[17px] font-semibold">Set up with your AI</h2>
            <p className="text-ink-2 text-[14px]">
              ChatGPT, Claude or Grok already knows your business and how you write. It answers the
              questions your customers actually asked, in your voice. About 3 minutes.
            </p>
          </div>
          <button
            type="submit"
            name="way"
            value="ai"
            className="border-line-strong bg-surface hover:bg-subtle inline-flex min-h-11 items-center justify-center rounded-xl border px-4 text-sm font-semibold"
          >
            Use my AI
          </button>
        </form>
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
