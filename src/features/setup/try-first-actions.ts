"use server";

import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { generateDraft } from "@/features/drafting";
import { retrieveKbEntries } from "@/features/knowledge-base";
import { loadKnowFaster } from "@/features/knowledge-base/know-faster-data";
import { addWebsiteAction } from "@/features/knowledge-base/listing-actions";
import { answerListing, searchListingAgain } from "@/features/knowledge-base/listing-run";
import { getTenantFor } from "@/features/tenants";
import { recordJourney } from "@/lib/journey";
import { getPracticeLlmClientOrNull, loadTenantAiSpend, type LlmClient } from "@/lib/llm";
import { getPlacesClient } from "@/lib/places";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";
import { makeBrandForTry } from "./actions";
import {
  CHECK_WITH_OWNER,
  demoFactsPrompt,
  demoFactsSchema,
  demoQuestionsPrompt,
  demoQuestionsSchema,
  parseTellInput,
  photoReadPrompt,
  photoReadSchema,
  SAMPLE_CAFE,
  threadSchema,
} from "./try-first";
import { groundedDemoFacts } from "./try-first-facts";
import {
  demoFactsOf,
  ensureListingRow,
  flagHeavyUse,
  forgetListingForTry,
  heldGoogleFacts,
  replaceDemoFacts,
} from "./try-first-store";

// Try it first (board "Try it first, round 2: one sentence", approved 15 Dec): the screen's
// server calls. Each returns a plain result and never throws to the page; failures go to Sentry
// with ids only (the owner's words are never logged, rule 10).

type Failed = { ok: false; reason: "failed" };
const FAILED: Failed = { ok: false, reason: "failed" };

/** The open business for Try it first (made quietly, with no Zernio profile, if there's none). */
async function tryTenant() {
  await makeBrandForTry();
  return getTenantFor("brand.settings");
}

/**
 * The demo's AI client (calls recorded as `practice`), or null when the business has reached its
 * monthly AI cap (review fix 4: never past the cap, like every other owner-started AI feature) or
 * when the cap can't be checked.
 */
async function demoLlm(tenantId: string): Promise<LlmClient | null> {
  const llm = getPracticeLlmClientOrNull();
  if (!llm) return null;
  try {
    const spend = await loadTenantAiSpend(getServiceClient(), tenantId, new Date());
    return spend.level === "reached" ? null : llm;
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId, step: "try_first_cap" } });
    return null;
  }
}

async function questionsFor(
  llm: LlmClient,
  tenantId: string,
  facts: { title: string; content: string }[],
) {
  if (!facts.length) return null;
  const { object } = await llm.generateObject({
    purpose: "demo",
    tenantId,
    schema: demoQuestionsSchema,
    ...demoQuestionsPrompt(facts),
    mock: () => ({
      questions: ["What do you sell?", "How much does it cost?", "When can I come by?"],
    }),
  });
  return object.questions;
}

export type TellResult =
  { ok: true; questions: string[] } | { ok: false; reason: "thin" | "failed" };

/**
 * "Show me what customers ask": the sentence (or a photo's lines) becomes Teach Waggle facts
 * ("to check", replacing earlier ones), then three questions a customer would ask. Too thin:
 * nothing is saved and no AI is called.
 */
export async function tellWaggle(input: unknown): Promise<TellResult> {
  const parsed = parseTellInput(input);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };
  const tenant = await tryTenant();
  if (!tenant) return FAILED;
  const llm = await demoLlm(tenant.id);
  if (!llm) return FAILED;
  try {
    const db = getServiceClient();
    const { text, source } = parsed;
    const { object } = await llm.generateObject({
      purpose: "demo",
      tenantId: tenant.id,
      schema: demoFactsSchema,
      ...demoFactsPrompt(text),
      mock: () => ({
        facts: [
          { title: "What you told me", content: text.slice(0, 300), kind: "answer" as const },
        ],
      }),
    });
    // Only facts the owner's words support (review fix 1, rule 8).
    const facts = groundedDemoFacts(object.facts, text);
    if (!facts.length) return { ok: false, reason: source === "photo" ? "failed" : "thin" };
    await replaceDemoFacts(
      { db, llm },
      { tenantId: tenant.id, userId: tenant.userId, via: source },
      facts,
    );
    const questions = await questionsFor(llm, tenant.id, await demoFactsOf(db, tenant.id));
    if (!questions) return FAILED;
    await recordJourney(db, {
      userId: tenant.userId,
      organizationId: tenant.organizationId,
      tenantId: tenant.id,
      step: "try_first_opened",
      details: { via: source },
      once: "try_first_opened",
    });
    return { ok: true, questions };
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "try_first_tell" } });
    return FAILED;
  }
}

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

export type PhotoResult = { ok: true; lines: string[] } | { ok: false };

/**
 * "Or snap your price list or menu": the photo is read for its words (the image is never stored).
 * Wrong type, too big or unreadable: { ok: false } ("I couldn't read that one…"), with no AI call
 * for the first two.
 */
export async function readPricePhoto(form: FormData): Promise<PhotoResult> {
  const file = form.get("photo");
  if (!(file instanceof File) || !PHOTO_TYPES.includes(file.type) || file.size > PHOTO_MAX_BYTES) {
    return { ok: false };
  }
  const tenant = await tryTenant();
  if (!tenant) return { ok: false };
  const llm = await demoLlm(tenant.id);
  if (!llm) return { ok: false };
  try {
    const data = Buffer.from(await file.arrayBuffer()).toString("base64");
    const { object } = await llm.generateObject({
      purpose: "demo",
      tenantId: tenant.id,
      schema: photoReadSchema,
      ...photoReadPrompt(),
      image: { data, mediaType: file.type },
      mock: () => ({ readable: true, lines: ["Sample item $10", "Order 2 days ahead"] }),
    });
    if (!object.readable || !object.lines.length) return { ok: false };
    return { ok: true, lines: object.lines };
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "try_first_photo" } });
    return { ok: false };
  }
}

const askSchema = z.object({
  question: z.string().trim().min(1).max(300),
  sample: z.boolean().optional(),
  // A reply in the conversation (board RTryChat, 16 Dec): the earlier turns, capped (threadSchema).
  history: threadSchema.optional(),
});

export type AskResult = { ok: true; reply: string; checkWithOwner: boolean } | Failed;

/**
 * "Ask Waggle": Waggle's real reply engine answers. The sample café's facts are handed to it
 * directly (never saved); otherwise the business's own facts and any Google details it confirmed.
 * When the facts don't cover it: "Good question! Let me check with the owner…".
 */
export async function askWaggle(input: unknown): Promise<AskResult> {
  const parsed = askSchema.safeParse(input);
  if (!parsed.success) return FAILED;
  const tenant = await tryTenant();
  if (!tenant) return FAILED;
  const llm = await demoLlm(tenant.id);
  if (!llm) return FAILED;
  const db = getServiceClient();
  try {
    const { question, sample, history } = parsed.data;
    const facts = sample
      ? SAMPLE_CAFE.facts
      : [
          ...(await retrieveKbEntries({ db, llm }, { tenantId: tenant.id, query: question })),
          ...(await heldGoogleFacts(db, tenant.id)),
        ];
    const draft = await generateDraft(
      { db, llm },
      {
        tenantId: tenant.id,
        businessName: sample ? SAMPLE_CAFE.name : tenant.name,
        kind: "dm",
        category: "faq",
        text: question,
        facts,
        // Context like a real DM thread, never facts (rule 8): answers still come only from `facts`.
        ...(history?.length ? { history } : {}),
      },
    );
    await recordJourney(db, {
      userId: tenant.userId,
      organizationId: tenant.organizationId,
      tenantId: tenant.id,
      step: "try_first_answered",
      details: { sample: !!sample, checked: draft.needsHuman },
    });
    await flagHeavyUse(db, { tenantId: tenant.id, userId: tenant.userId });
    return draft.needsHuman || !draft.result.reply.trim()
      ? { ok: true, reply: CHECK_WITH_OWNER, checkWithOwner: true }
      : { ok: true, reply: draft.result.reply, checkWithOwner: false };
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "try_first_ask" } });
    return FAILED;
  }
}

/** "Connect Instagram…" from the demo: counted, then the page opens the Connect sheet. */
export async function tryFirstConnect(): Promise<void> {
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return;
  await recordJourney(getServiceClient(), {
    userId: tenant.userId,
    organizationId: tenant.organizationId,
    tenantId: tenant.id,
    step: "try_first_connect",
    details: {},
  });
}

const findSchema = z.object({
  name: z.string().trim().min(1).max(120),
  city: z.string().trim().max(80),
});

export type FindResult =
  { ok: true; found: { placeId: string; name: string; where: string } | null } | Failed;

/** "Find my business": the Google lookup Waggle runs after connect, run now. */
export async function findListingForTry(input: unknown): Promise<FindResult> {
  const parsed = findSchema.safeParse(input);
  if (!parsed.success) return FAILED;
  const tenant = await tryTenant();
  if (!tenant) return FAILED;
  const db = getServiceClient();
  try {
    await ensureListingRow(db, tenant.id);
    const { result } = await searchListingAgain(
      { db, places: getPlacesClient(), social: getSocialProvider },
      { tenantId: tenant.id, userId: tenant.userId, ...parsed.data },
    );
    if (result !== "asking") return { ok: true, found: null };
    const view = await loadKnowFaster(db, tenant.id, null);
    const card = view?.ask?.cards[0];
    if (!card) return { ok: true, found: null };
    return {
      ok: true,
      found: {
        placeId: card.placeId,
        name: card.name,
        where: parsed.data.city || card.address || "",
      },
    };
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "try_first_find" } });
    return FAILED;
  }
}

export type AnswerResult = { ok: true; added: string[]; questions: string[] | null } | Failed;

/** The found card's "this is me" (or "Not you?"): Google's details are held "to check". */
export async function answerListingForTry(input: unknown): Promise<AnswerResult> {
  const parsed = z
    .union([
      z.object({ placeId: z.string().regex(/^[A-Za-z0-9_-]{1,300}$/) }),
      z.object({ notMe: z.literal(true) }),
    ])
    .safeParse(input);
  if (!parsed.success) return FAILED;
  const tenant = await getTenantFor("brand.settings");
  if (!tenant) return FAILED;
  const db = getServiceClient();
  try {
    if (!("placeId" in parsed.data)) {
      // "Not you?" after the card was added: Google's details go at once (also from confirmed).
      await forgetListingForTry(db, tenant.id, tenant.userId);
      return { ok: true, added: [], questions: null };
    }
    const r = await answerListing(db, {
      tenantId: tenant.id,
      userId: tenant.userId,
      answer: "yes",
      placeId: parsed.data.placeId,
    });
    if (!r.ok) return { ok: true, added: [], questions: null };
    const held = await heldGoogleFacts(db, tenant.id);
    const llm = await demoLlm(tenant.id);
    const questions = llm
      ? await questionsFor(llm, tenant.id, await demoFactsOf(db, tenant.id))
      : null;
    // "Added: hours, address, phone" (the board's words for what Google gave).
    const word: Record<string, string> = {
      "google-hours": "hours",
      "google-address": "address",
      "google-phone": "phone",
      "google-service": "takeout and delivery",
    };
    return { ok: true, added: held.map((h) => word[h.id] ?? h.title.toLowerCase()), questions };
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "try_first_answer" } });
    return FAILED;
  }
}

/** "Read my website": the same website reading as after connect (facts arrive "to check"). */
export async function addWebsiteForTry(url: unknown): Promise<{ ok: boolean; error?: string }> {
  const tenant = await tryTenant();
  if (!tenant) return { ok: false };
  await ensureListingRow(getServiceClient(), tenant.id).catch(() => undefined);
  const r = await addWebsiteAction({ url });
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}
