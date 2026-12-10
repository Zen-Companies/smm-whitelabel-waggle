import { z } from "zod";

// What the owner's AI (or a paste) can write during setup (approved 30 Nov). Every item lands as
// "to check": nothing here is used for replies until the owner confirms it. Pure.

export const BUSINESS_FIELDS = ["name", "type", "address", "hours", "area", "contact"] as const;
export type BusinessField = (typeof BUSINESS_FIELDS)[number];

/** The field's label on the review screen and the live page. */
export const FIELD_LABEL: Record<BusinessField, string> = {
  name: "Business name",
  type: "Type of business",
  address: "Address",
  hours: "Hours",
  area: "Area you cover",
  contact: "Contact",
};

/**
 * The business info title a confirmed field is saved under (the titles setup and found facts
 * already use, so Waggle finds them the same way). Name and type are saved on the business.
 */
export const FIELD_KB_TITLE: Partial<Record<BusinessField, string>> = {
  address: "Address",
  hours: "Opening hours",
  area: "Area you cover",
  contact: "Contact",
};

export const FIELD_MAX: Record<BusinessField, number> = {
  name: 80,
  type: 80,
  address: 200,
  hours: 300,
  area: 200,
  contact: 200,
};

export const OFFERS_MAX = 40;
export const OFFER_ITEM_MAX = 120;
export const PRICE_MAX = 60;
export const ANSWER_QUESTION_MAX = 200;
export const ANSWER_MAX = 1000;
export const ANSWERS_MAX = 40;

/** Business info lines titled with each offer's price, and the ones without. */
export const PRICES_TITLE = "Prices";
export const OFFER_TITLE = "What we offer";

const text = (max: number) => z.string().trim().min(1).max(max);

export const offerSchema = z.object({
  item: text(OFFER_ITEM_MAX).describe('The product or service, e.g. "Flat white".'),
  price: z
    .string()
    .trim()
    .max(PRICE_MAX)
    .nullish()
    .describe('Its price as the owner says it, e.g. "$4.50" or "from $30". Leave out if unsure.'),
});
export type Offer = { item: string; price: string | null };

export const businessInfoSchema = z.object({
  name: text(FIELD_MAX.name).optional().describe("The business's name."),
  type: text(FIELD_MAX.type)
    .optional()
    .describe('What kind of business, in a few words: "café", "hair salon", "plumber".'),
  address: text(FIELD_MAX.address).optional().describe("Street address, or where to find it."),
  hours: text(FIELD_MAX.hours)
    .optional()
    .describe('Opening hours for each day, e.g. "Mon–Fri 7:00–18:00, Sat 8:00–14:00, Sun closed".'),
  area: text(FIELD_MAX.area)
    .optional()
    .describe("Areas served, for mobile or delivery businesses."),
  contact: text(FIELD_MAX.contact).optional().describe("Phone, email or website for customers."),
  offers: z
    .array(offerSchema)
    .max(OFFERS_MAX)
    .optional()
    .describe("Products or services, each with a price only when the owner gave one."),
});
export type BusinessInfo = z.infer<typeof businessInfoSchema>;

export const answerSchema = z.object({
  question: text(ANSWER_QUESTION_MAX),
  answer: text(ANSWER_MAX),
});
export type AnswerPair = z.infer<typeof answerSchema>;

export type SetupItemKind = "business" | "offer" | "answer" | "voice";
export type SetupItemStatus = "to_check" | "confirmed" | "discarded";

/** One "to check" item as the screens see it. */
export interface SetupItem {
  id: string;
  kind: SetupItemKind;
  field: BusinessField | null;
  title: string;
  content: string;
  price: string | null;
  examples: { question: string; reply: string }[] | null;
  source: "assistant" | "paste";
  clientName: string | null;
  createdAt: string;
}

export const isBusinessField = (v: unknown): v is BusinessField =>
  typeof v === "string" && (BUSINESS_FIELDS as readonly string[]).includes(v);

/** Pure: an offer as one business info line ("Flat white: $4.50" or "Flat white"). */
export const offerLine = (o: { item: string; price: string | null }) =>
  o.price ? `${o.item}: ${o.price}` : o.item;
