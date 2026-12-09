import { z } from "zod";

// The owner's voice (Set up with your AI, approved 30 Nov): a short tone description and 3 to 5
// example replies, per brand. Drafting uses it for STYLE only (length, emoji, greeting, sign-off);
// facts still come only from confirmed business info. Shared by setup (ai-setup), Teach Waggle
// and drafting. Pure.

export const VOICE_TONE_MAX = 400;
export const VOICE_EXAMPLES_MIN = 3;
export const VOICE_EXAMPLES_MAX = 5;
export const VOICE_QUESTION_MAX = 200;
export const VOICE_REPLY_MAX = 400;

export const voiceExampleSchema = z.object({
  question: z.string().trim().min(2).max(VOICE_QUESTION_MAX),
  reply: z.string().trim().min(1).max(VOICE_REPLY_MAX),
});
export type VoiceExample = z.infer<typeof voiceExampleSchema>;

export const voiceProfileSchema = z.object({
  tone: z.string().trim().min(3).max(VOICE_TONE_MAX),
  examples: z.array(voiceExampleSchema).min(VOICE_EXAMPLES_MIN).max(VOICE_EXAMPLES_MAX),
});
export type VoiceProfile = z.infer<typeof voiceProfileSchema>;

/** Examples as stored (jsonb): the valid ones, at most 5; never throws. */
export function examplesOf(json: unknown): VoiceExample[] {
  if (!Array.isArray(json)) return [];
  return json
    .flatMap((e) => {
      const r = voiceExampleSchema.safeParse(e);
      return r.success ? [r.data] : [];
    })
    .slice(0, VOICE_EXAMPLES_MAX);
}

/** A stored row as a profile, or null when it has no usable tone. */
export function voiceFromRow(
  row: { tone: string | null; examples: unknown } | null | undefined,
): VoiceProfile | null {
  const tone = row?.tone?.trim();
  if (!tone) return null;
  return { tone: tone.slice(0, VOICE_TONE_MAX), examples: examplesOf(row?.examples) };
}

/** Text the prompt shows as data: one line, no fences that could close the block. */
const flat = (s: string, max: number) =>
  s
    .replace(/\s+/g, " ")
    .replace(/<\/?voice>/gi, "")
    .trim()
    .slice(0, max);

/**
 * The YOUR VOICE block of the draft prompt (2026-12-09.2). Says twice that it is style only: the
 * examples' prices, times, names and promises are never facts.
 */
export function voicePromptBlock(voice: VoiceProfile | null | undefined): string | null {
  if (!voice) return null;
  const lines = [
    "YOUR VOICE (how the owner writes; copy the style only: length, greeting, emoji, sign-off. Any price, time, name, offer or promise in it is NOT a fact):",
    "<voice>",
    `Tone: ${flat(voice.tone, VOICE_TONE_MAX)}`,
    ...voice.examples.map(
      (e) =>
        `Example. Customer: ${flat(e.question, VOICE_QUESTION_MAX)} / Owner: ${flat(e.reply, VOICE_REPLY_MAX)}`,
    ),
    "</voice>",
  ];
  return lines.join("\n");
}
