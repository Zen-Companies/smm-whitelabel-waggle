import { z } from "zod";
import { PASTE_MAX } from "@/features/ai-setup";
import { POST_TEXT_MAX } from "@/features/publishing";
import { threadSchema } from "../try-first";
import { ANSWER_MAX, WORDS_MAX } from "./day";

// What the day's Server Actions take. Each action checks its own; the phone app's endpoint checks
// the same (features/mobile/entries). Here because a "use server" file can only export actions.

export const aiAnswerSchema = z.string().trim().max(PASTE_MAX);
export const typedSchema = z.string().trim().max(WORDS_MAX);
export const settleSchema = z.object({ key: z.string().min(1).max(200), factId: z.uuid() });
export const weekdaySchema = z.object({ weekday: z.number().int().min(0).max(6) });
export const shownSchema = z.object({
  seconds: z.number().min(0).max(3600),
  lines: z.number().int().min(0).max(5),
});

export const filesSchema = z.object({
  kind: z.enum(["photos", "file"]),
  files: z
    .array(
      z.object({
        name: z.string().max(300),
        type: z.string().max(100),
        size: z.number().int().nonnegative(),
      }),
    )
    .min(1)
    .max(50),
});

export const fixSchema = z.object({
  ref: z.union([z.enum(["name", "tone"]), z.uuid()]),
  value: z.string().trim().max(4000),
});

export const dayPostSchema = z.object({
  id: z.uuid(),
  /** Change it: the owner's version. */
  text: z.string().trim().min(1).max(POST_TEXT_MAX).optional(),
  /** Looks good. */
  approve: z.boolean().optional(),
});

export const askSchema = z.object({
  question: z.string().trim().min(1).max(300),
  history: threadSchema,
});

export const teachSchema = z.object({
  id: z.uuid(),
  answer: z.string().trim().min(1).max(ANSWER_MAX),
});
