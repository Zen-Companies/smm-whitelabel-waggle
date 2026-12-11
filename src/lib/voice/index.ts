import type { ServiceClient } from "@/lib/supabase/service";
import { voiceFromRow, type VoiceProfile } from "./profile";

export {
  examplesOf,
  VOICE_EXAMPLES_MAX,
  VOICE_EXAMPLES_MIN,
  VOICE_QUESTION_MAX,
  VOICE_REPLY_MAX,
  VOICE_TONE_MAX,
  voiceExampleSchema,
  voiceFromRow,
  voiceProfileSchema,
  voicePromptBlock,
} from "./profile";
export type { VoiceExample, VoiceProfile } from "./profile";

/** The brand's confirmed voice, or null. Never the one still waiting to be checked in setup. */
export async function loadVoiceProfile(
  db: ServiceClient,
  tenantId: string,
): Promise<VoiceProfile | null> {
  const { data, error } = await db
    .from("voice_profiles")
    .select("tone, examples")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(`voice profile lookup failed: ${error.message}`);
  return voiceFromRow(data);
}
