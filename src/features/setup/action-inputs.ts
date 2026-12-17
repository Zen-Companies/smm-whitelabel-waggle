import { z } from "zod";
import { PASTE_MAX, PRICE_MAX } from "@/features/ai-setup";
import { POST_TEXT_MAX } from "@/features/publishing";
import { BRAND_NAME_MAX } from "@/features/tenants";
import { ASK_FIRST_IDS, CUSTOM_MAX, isCustomTopic } from "@/lib/ask-first";
import { voiceExampleSchema, VOICE_EXAMPLES_MAX } from "@/lib/voice";
import { MISSING_FIELDS } from "./chat";
import { FACT_FIELDS, TYPED_MAX } from "./chat-fields";
import { openDaysSchema } from "./chat-hours";
import { FACT_ASKS, IDEA_MAX } from "./first-post";
import { IDEA_DRAFTS } from "./first-post-ideas";
import { WRITE_MODES } from "./first-post-prompt";
import { SETUP_SCREENS } from "./flow";
import { startPathSchema } from "./start-path";
import { BUSINESS_KINDS, CUSTOM_KIND_MAX } from "./starter";
import { KNOW_FIELDS } from "./what-i-know";

// What setup's Server Actions take. Each action checks its own; the phone app's endpoint checks the
// same (features/mobile/entries). Here because a "use server" file can only export actions.

// --- actions.ts

export const setupScreenSchema = z.enum(SETUP_SCREENS);

/** "itemId:draftId" for each reply ticked. */
export const replyPairsSchema = z
  .array(z.string().regex(/^[0-9a-f-]{36}:[0-9a-f-]{36}$/i))
  .min(1)
  .max(200);

export const waitingAnswerSchema = z.object({
  itemId: z.uuid(),
  facts: z.string().trim().min(1, "Type the answer first.").max(2000, "Keep it shorter."),
});

export const itemIdsSchema = z.array(z.uuid()).max(500);

export const finishSetupSchema = z.object({
  // Built-in topics and the owner's own ("custom:…", approved 21 Nov). Refunds and complaints is
  // always on, chosen or not.
  topics: z
    .array(z.union([z.enum(ASK_FIRST_IDS), z.string().refine(isCustomTopic)]))
    .max(ASK_FIRST_IDS.length + CUSTOM_MAX)
    // At most CUSTOM_MAX of the owner's own, as everywhere else they're added.
    .refine((t) => new Set(t.filter(isCustomTopic)).size <= CUSTOM_MAX)
    .transform((t) => [...new Set(["refunds", ...t])]),
  mode: z.enum(["approve", "auto"]),
});

// --- ai-actions.ts

export const editItemSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(200).optional(),
  content: z.string().trim().max(2000).optional(),
  price: z.string().trim().max(PRICE_MAX).nullable().optional(),
  examples: z.array(voiceExampleSchema).max(VOICE_EXAMPLES_MAX).optional(),
});

export const confirmItemsSchema = z.object({
  itemIds: z.array(z.uuid()).min(1).max(200),
  pricesTicked: z.array(z.uuid()).max(200),
});

export const pastedSchema = z.object({ text: z.string().max(PASTE_MAX) });
export const itemIdSchema = z.object({ id: z.uuid() });

// --- answer-actions.ts

export const sendAnswerSchema = z.object({
  itemId: z.uuid(),
  draftId: z.uuid(),
  body: z.string().trim().max(2000).optional(),
});

export const ANSWER_STEPS = [
  "missed_viewed",
  "answer_started",
  "answers_done",
  "chip_tapped",
] as const;

/** A business fact typed while answering: `days` for the hours, `value` for the others. */
export const knownFactSchema = z.object({
  field: z.enum(KNOW_FIELDS),
  entryId: z.uuid().nullable(),
  value: z.string().max(2000).optional(),
  days: openDaysSchema.optional(),
});
export const factAnswerSchema = knownFactSchema.extend({ itemId: z.uuid() });
export const answerStepSchema = z.object({
  step: z.enum(ANSWER_STEPS),
  details: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .optional(),
});

// --- chat-actions.ts

const KIND_KEYS = BUSINESS_KINDS.map((k) => k.key) as [string, ...string[]];

/** The owner's bubble, kept as first answered. */
const label = z.string().trim().max(1000).optional();

export const chatAnswerSchema = z.discriminatedUnion("step", [
  z.object({
    step: z.literal("name"),
    name: z.string().trim().min(1).max(BRAND_NAME_MAX),
    label,
  }),
  z.object({
    step: z.literal("kind"),
    kind: z.enum(KIND_KEYS),
    words: z.string().trim().max(CUSTOM_KIND_MAX).optional(),
    label,
  }),
  z.object({
    step: z.literal("facts"),
    checked: z.array(z.uuid()).max(20),
    toAsk: z.array(z.enum(MISSING_FIELDS)).max(MISSING_FIELDS.length),
    label,
  }),
  z.object({
    step: z.literal("missing"),
    field: z.enum(MISSING_FIELDS),
    outcome: z.enum(["saved", "skipped"]),
  }),
  z.object({
    step: z.literal("replies"),
    replies: z.enum(["sent", "skipped", "none"]),
    sent: z.number().int().min(0).max(1000),
    label,
  }),
  z.object({ step: z.literal("needyou") }),
  z.object({ step: z.literal("topics"), topics: z.array(z.string().max(80)).max(40), label }),
  z.object({ step: z.literal("mode"), mode: z.enum(["approve", "auto"]), label }),
]);

export const typedInputSchema = z.object({
  text: z.string().trim().min(1).max(TYPED_MAX),
  target: z.object({ field: z.enum(FACT_FIELDS), id: z.uuid().nullable() }).nullable(),
});

export const chatFactSchema = z.object({
  field: z.enum(FACT_FIELDS),
  value: z.string().max(2000),
  entryId: z.uuid().nullable(),
});

export const chatHoursSchema = z.object({
  days: openDaysSchema.refine((d) => d.length > 0, "no open day"),
  entryId: z.uuid().nullable(),
});

export const entryIdSchema = z.object({ entryId: z.uuid() });

// --- start-path-actions.ts

export const pickPathSchema = z.object({
  path: startPathSchema,
  /** Where it was tapped: the result card, 5a, or the choice after "already read" (7 Dec). */
  from: z.enum(["choice", "nothing", "read_before"]),
  /** What the card marked SUGGESTED (for the log). */
  suggested: startPathSchema.nullable(),
});

// --- first-post-actions.ts

export const postFactSchema = z.discriminatedUnion("ask", [
  z.object({ ask: z.literal("name"), name: z.string().trim().min(1).max(BRAND_NAME_MAX) }),
  z.object({
    ask: z.literal("kind"),
    kind: z.enum(KIND_KEYS),
    words: z.string().trim().max(CUSTOM_KIND_MAX).optional(),
  }),
  z.object({ ask: z.literal("place"), value: z.string().max(400) }),
]);

export const skippedFactSchema = z.object({ ask: z.enum(FACT_ASKS) });
export const pagePhotoSchema = z.object({ postId: z.string().min(1).max(200) });
export const sentPostSchema = z.object({ postId: z.string().uuid() });

export const postIdeasSchema = z.object({
  more: z.boolean(),
  /** Titles already shown, so "Show 3 more" brings new ones. */
  avoid: z.array(z.string().trim().min(1).max(80)).max(IDEA_DRAFTS * 2),
});

export const writePostSchema = z.object({
  mode: z.enum(WRITE_MODES),
  idea: z.string().trim().min(1).max(IDEA_MAX),
  current: z.string().max(POST_TEXT_MAX),
  hasPhoto: z.boolean(),
});

export const postMediaSchema = z.object({
  url: z.string().max(2000),
  type: z.enum(["image", "video"]),
  seconds: z.number().nonnegative().max(36_000).nullish(),
  width: z.number().int().positive().max(20_000).nullish(),
  height: z.number().int().positive().max(20_000).nullish(),
});

export const firstPostSchema = z.object({
  text: z.string().trim().min(1).max(POST_TEXT_MAX),
  media: postMediaSchema.nullable(),
  /** TikTok: the owner ticked "I've checked this post and agree to publish it to TikTok". */
  consent: z.boolean().optional(),
});

// --- next-posts-actions.ts

export const savedPostSchema = firstPostSchema.extend({ id: z.string().uuid() });
export const savedPostIdSchema = z.object({ id: z.string().uuid() });
