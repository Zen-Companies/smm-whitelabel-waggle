import { timingSafeEqual } from "node:crypto";
import * as Sentry from "@sentry/nextjs";
import { after } from "next/server";
import { z } from "zod";
import { kickCatchUp, MAX_KICK_HOPS, runCatchUpSlice } from "@/features/catch-up";
import { getProductionSteps } from "@/features/inbox";
import {
  findFactsAfterConnect,
  findListingsAfterConnect,
  readPendingWebsites,
} from "@/features/knowledge-base";
import { buildProfileAfterConnect } from "@/features/setup";
import { getClassifier } from "@/lib/classifier";
import { createDeadline } from "@/lib/jobs";
import { getLlmClientOrNull } from "@/lib/llm";
import { getPlacesClient } from "@/lib/places";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";
import { getFetchDeps } from "@/lib/web-read";

// First connect (20 Nov): runs one brand's catch-up right after its account was connected
// (kicked by the connect handler, then by itself while the catch-up isn't ready), so the reading
// screen's counters move within seconds instead of waiting for the once-a-minute job.
// `Authorization: Bearer CRON_SECRET`, like /api/jobs/process. Answers 202 at once; the work runs
// after the response, within this route's max duration.
export const maxDuration = 60;

const bodySchema = z.object({
  tenantId: z.uuid(),
  hop: z.number().int().min(0).max(MAX_KICK_HOPS).default(0),
});

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (!secret || !header.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice("Bearer ".length));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request: Request): Promise<Response> {
  if (!authorized(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid body" }, { status: 400 });
  const { tenantId, hop } = parsed.data;
  const deadline = createDeadline({ maxMs: 55_000 });

  // Setup item G: the business profile right after connect (page category, bio, recent captions),
  // alongside the read so the reading screen isn't held up. One AI call per brand, ever.
  after(async () => {
    try {
      await buildProfileAfterConnect(
        {
          db: getServiceClient(),
          llm: getLlmClientOrNull(),
          social: getSocialProvider,
          shouldContinue: () => deadline.remainingMs() > 15_000,
        },
        { tenantId, limit: 1 },
      );
    } catch (error) {
      // Ids only (CLAUDE.md rule 10).
      Sentry.captureException(error, { extra: { tenantId, step: "profile" } });
    }
  });

  // Know the business faster (board RKnowFaster, decision 4): beside the read, the Google
  // listing search (once per brand, at its first connect) and the website or link in bio, so
  // "Is this you?" fills the wait. Each is claimed in business_listings, so the hops don't repeat.
  after(async () => {
    try {
      const db = getServiceClient();
      await findListingsAfterConnect(
        { db, places: getPlacesClient(), social: getSocialProvider },
        { tenantId, limit: 1 },
      );
      await readPendingWebsites(
        {
          db,
          llm: getLlmClientOrNull(),
          fetch: getFetchDeps(),
          shouldContinue: () => deadline.remainingMs() > 20_000,
        },
        { tenantId, limit: 1 },
      );
    } catch (error) {
      Sentry.captureException(error, { extra: { tenantId, step: "know_faster" } });
    }
  });

  after(async () => {
    try {
      const { phase } = await runCatchUpSlice(
        {
          db: getServiceClient(),
          social: getSocialProvider,
          llm: getLlmClientOrNull(),
          classifier: getClassifier(),
          steps: getProductionSteps(),
          deadline,
          findFacts: (id, shouldContinue) =>
            findFactsAfterConnect(
              {
                db: getServiceClient(),
                llm: getLlmClientOrNull(),
                social: getSocialProvider,
                shouldContinue,
              },
              { tenantId: id, limit: 1 },
            ).catch((e: unknown) => Sentry.captureException(e, { extra: { tenantId: id } })),
        },
        tenantId,
      );
      // No bio (11 Dec): a Google search waiting for the read's posts goes now that the slice has
      // listed them, while the owner is still on the reading screen (nothing waits: no call).
      await findListingsAfterConnect(
        {
          db: getServiceClient(),
          places: getPlacesClient(),
          social: getSocialProvider,
          shouldContinue: () => deadline.remainingMs() > 20_000,
        },
        { tenantId, limit: 1 },
      ).catch((e: unknown) =>
        Sentry.captureException(e, { extra: { tenantId, step: "know_faster_posts" } }),
      );
      if (phase && phase !== "ready") kickCatchUp(tenantId, hop + 1);
    } catch (error) {
      // Our own error text only, never customer text (CLAUDE.md rule 10).
      Sentry.captureException(error, { extra: { tenantId, hop } });
    }
  });
  return Response.json({ accepted: true }, { status: 202 });
}
