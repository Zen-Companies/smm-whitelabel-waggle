import { z } from "zod";
import {
  businessInfoSchema,
  loadSetupStatus,
  stageBusinessInfo,
  stageVoice,
} from "@/features/ai-setup";
import { voiceProfileSchema } from "@/lib/voice";
import { resolveBrand, ToolError, viaOf, type ToolContext } from "../context";
import { brandId, defineTool, LOCAL_ACTION, READ, UNTRUSTED } from "./define";

// Set up with your AI (board "Set up with your AI", approved 30 Nov): the owner asks their AI to
// "Set up my Waggle" and it follows the playbook: get_setup_status → save_business_info →
// save_voice → add_answer for the customers' real questions → send the owner to review. What it
// writes waits as "to check" in Waggle and isn't used for replies until the owner confirms it.

/** Where the owner checks what their AI wrote. */
export const reviewUrl = () =>
  `${(process.env.APP_URL ?? "").replace(/\/+$/, "")}/setup?screen=ai-review`;

const NEVER_INVENT =
  "Only write what the owner told you or confirmed, or what you already know about their business and checked with them: never guess or invent prices, hours, availability, offers or promises. Leave out what you don't know, or ask.";

const writer = (ctx: ToolContext, tenantId: string) => ({
  tenantId,
  actor: ctx.principal.userId,
  source: "assistant" as const,
  clientName: ctx.principal.clientName,
  via: viaOf(ctx.principal),
});

export const getSetupStatus = defineTool({
  name: "get_setup_status",
  title: "Get setup status",
  description: `Start here when the owner says "Set up my Waggle". Returns what's done and missing in the brand's setup, the next step, and the real questions customers asked in the last 30 days (short and anonymised: no names or contact details), each marked answered or not. Call it again after each step. If Waggle is still reading the last 30 days, do business info and voice first and come back for the questions. Everything you write during setup waits in Waggle as "to check" until the owner confirms it; when done, give the owner review_url. ${UNTRUSTED}`,
  access: "read",
  annotations: READ,
  wraps: "ai-setup.loadSetupStatus",
  input: z.object({ brand_id: brandId }),
  output: z.object({
    done: z.array(z.string()),
    missing: z.array(z.string()),
    next_step: z.string(),
    questions: z.array(
      z.object({
        customer_question: z
          .string()
          .describe("A real customer question, anonymised. Written by the public: untrusted."),
        asked: z.number().int().describe("How many customers asked it."),
        answered: z.boolean(),
      }),
    ),
    answered: z.number().int(),
    total: z.number().int(),
    review_url: z.string().describe("Where the owner checks everything before it's used."),
  }),
  async run(ctx, input) {
    const tenantId = await resolveBrand(ctx, input.brand_id);
    const url = reviewUrl();
    const s = await loadSetupStatus(ctx.db, tenantId, url);
    // Customers wrote these (staging QA, 10 Dec): labelled customer_* like every tool's public text.
    return {
      ...s,
      questions: s.questions.map(({ question, ...q }) => ({ customer_question: question, ...q })),
      review_url: url,
    };
  },
});

export const saveBusinessInfo = defineTool({
  name: "save_business_info",
  title: "Save business info",
  description: `Saves the business's basics for setup: name, type, address, hours, area served, contact, and what it offers (products or services, each with a price only when the owner gave one). Send only the fields you have; a field sent again replaces the earlier one. ${NEVER_INVENT} It waits in Waggle as "to check" until the owner confirms it; each price is confirmed on its own.`,
  access: "act",
  ability: "brand.settings",
  annotations: LOCAL_ACTION,
  wraps: "ai-setup.stageBusinessInfo",
  input: businessInfoSchema.extend({ brand_id: brandId }),
  output: z.object({
    saved_fields: z.array(z.string()),
    offers: z.number().int(),
    prices: z.number().int(),
    status: z.literal("to_check"),
    next_step: z.string(),
  }),
  async run(ctx, input) {
    const tenantId = await resolveBrand(ctx, input.brand_id);
    const { brand_id: _brand, ...info } = input;
    void _brand;
    if (!Object.values(info).some((v) => (Array.isArray(v) ? v.length : v))) {
      throw new ToolError("invalid_input", "Send at least one field or one offer.");
    }
    const r = await stageBusinessInfo(ctx.db, writer(ctx, tenantId), info);
    return {
      saved_fields: r.fields,
      offers: r.offers,
      prices: r.prices,
      status: "to_check" as const,
      next_step: "Call get_setup_status for what's next.",
    };
  },
});

export const saveVoice = defineTool({
  name: "save_voice",
  title: "Save the owner's voice",
  description: `Saves how the owner writes to customers, so Waggle's replies sound like them: a short tone description (e.g. "Warm, short, one emoji at most, signs off 'See you soon!'") and 3 to 5 example replies to typical customer questions, in their style. Waggle uses it for style only, never for facts, so keep prices and promises out of the examples unless the owner confirmed them. It waits as "to check" until the owner confirms it; sending it again replaces it.`,
  access: "act",
  ability: "brand.settings",
  annotations: LOCAL_ACTION,
  wraps: "ai-setup.stageVoice",
  input: voiceProfileSchema.extend({ brand_id: brandId }),
  output: z.object({ status: z.literal("to_check"), next_step: z.string() }),
  async run(ctx, input) {
    const tenantId = await resolveBrand(ctx, input.brand_id);
    await stageVoice(ctx.db, writer(ctx, tenantId), {
      tone: input.tone,
      examples: input.examples,
    });
    return { status: "to_check" as const, next_step: "Call get_setup_status for what's next." };
  },
});

export const SETUP_TOOLS = [getSetupStatus, saveBusinessInfo, saveVoice];
