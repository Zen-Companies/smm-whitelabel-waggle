import { z } from "zod";

// What the reading screen's answers take (listing-actions.ts). Each action checks its own; the
// phone app's endpoint checks the same. Here because a "use server" file can only export actions.

export const listingAnswerSchema = z.discriminatedUnion("answer", [
  z.object({ answer: z.literal("yes"), placeId: z.string().regex(/^[A-Za-z0-9_-]{1,300}$/) }),
  z.object({ answer: z.enum(["not_me", "none_of_these", "not_on_google"]) }),
]);

export const searchAgainSchema = z.object({
  name: z.string().trim().min(1).max(120),
  city: z.string().trim().max(80),
});

export const websiteSchema = z.object({ url: z.string().trim().min(1).max(500) });
