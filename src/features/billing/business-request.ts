import { z } from "zod";

// Walter's 8a "Talk to us" (combined onboarding, part 2, approved 5 Dec): the Business row on the
// plan page opens a short form; a real person gets back to them. Pure: the form's choices, its
// check and the note our team reads in HighLevel.

export const LOCATIONS = [
  { value: "1", label: "1" },
  { value: "2-5", label: "2 to 5" },
  { value: "6-20", label: "6 to 20" },
  { value: "20+", label: "More than 20" },
] as const;

export const REACH_BY = [
  { value: "email", label: "Email" },
  { value: "text", label: "Text" },
  { value: "call", label: "Call" },
] as const;

export const businessRequestSchema = z.object({
  businessName: z.string().trim().min(1, "Add your business's name.").max(120),
  locations: z.enum(["1", "2-5", "6-20", "20+"]),
  reachBy: z.enum(["email", "text", "call"]),
  note: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((v) => (v ? v : null)),
});
export type BusinessRequest = z.infer<typeof businessRequestSchema>;

const label = (list: readonly { value: string; label: string }[], v: string) =>
  list.find((x) => x.value === v)?.label ?? v;

/** The note on the HighLevel contact: what they told us, in their words. */
export function businessRequestNote(r: BusinessRequest): { title: string; body: string } {
  return {
    title: "Talk to us: Business plan",
    body: [
      `Business: ${r.businessName}`,
      `Locations: ${label(LOCATIONS, r.locations)}`,
      `Best way to reach them: ${label(REACH_BY, r.reachBy)}`,
      ...(r.note ? [`Note: ${r.note}`] : []),
    ].join("\n"),
  };
}

/** Thanks, in place: "Thanks, Sam". */
export function thanksTitle(firstName: string | null): string {
  return firstName ? `Thanks, ${firstName}` : "Thanks";
}
