import { timingSafeEqual } from "node:crypto";
import * as Sentry from "@sentry/nextjs";
import { after } from "next/server";
import {
  backfillComments,
  checkAccountsHealth,
  requestBackfillForAll,
  alertUnfinishedConnects,
  queueConnectNudges,
  sweepAbandonedConnects,
  sweepEndedFreeMonths,
} from "@/features/accounts";
import {
  deliverDueDigests,
  deliverPendingAlerts,
  enqueueDraftNudges,
  getMailer,
  handlePlatformPause,
  sendMorningAfterEmails,
} from "@/features/alerts";
import { syncAnalytics } from "@/features/analytics";
import { finishCatchUps, runCatchUps } from "@/features/catch-up";
import { crmClient, deliverCrmEvents, sweepInactive, sweepUsage } from "@/features/crm";
import {
  chargeUsageAtCost,
  checkPendingFreeMonthCards,
  queueYearlyMonths,
  releaseCancelledFreeMonthExtras,
  getStripe,
  grantReferralRewards,
  sendTrialReminders,
} from "@/features/billing";
import { armPostWords, sendQuietLeadFollowUps } from "@/features/automations";
import { syncAccountAutomations } from "@/features/automations/server";
import { pruneCalls } from "@/features/mcp";
import { purgeDueBrands } from "@/features/offboarding";
import { sweepIdleOrgs } from "@/features/idle";
import { escalateClosingDmWindows } from "@/features/approvals";
import { runWeeklyChecks, scheduleMondayChecks, sendWeeklyEmails } from "@/features/weekly";
import { getProductionSteps, pollFacebookReviews, processDueItems } from "@/features/inbox";
import { publishQueuedPosts, scheduleRepeats, settleMockPosts } from "@/features/publishing";
import {
  dropOldGoogleDetails,
  embedPendingEntries,
  findFactsAfterConnect,
  findListingsAfterConnect,
  retryListingsWithNewInfo,
  readPendingWebsites,
  settleUnansweredListings,
} from "@/features/knowledge-base";
import {
  buildBusinessProfiles,
  buildProfileAfterConnect,
  scheduleWantedPosts,
  sendResultsEmails,
} from "@/features/setup";
import { sweepDayFiles } from "@/features/setup/day";
import { getClassifier } from "@/lib/classifier";
import { createDeadline } from "@/lib/jobs";
import { getLlmClientOrNull } from "@/lib/llm";
import { getPlacesClient } from "@/lib/places";
import { getSocialProvider, resolveSocialProviderMode } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";
import { getFetchDeps } from "@/lib/web-read";

// Called every minute by pg_cron + pg_net with `Authorization: Bearer CRON_SECRET` (§7.2).
// 60 s max so runs don't overlap; the deadline stops claiming at 45 s.
export const maxDuration = 60;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (!secret || !header.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice("Bearer ".length));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Keeps the Zernio webhook warm (hotfix 8 Dec): after a quiet spell its first request took ~6 s
 * on staging, over Zernio's 5 s, so deliveries timed out and Zernio paused the endpoint. This job
 * runs every minute; a cheap GET after each run keeps that function awake. Never blocks the job.
 */
function warmZernioWebhook(): void {
  const appUrl = process.env.APP_URL;
  if (!appUrl) return;
  after(async () => {
    await fetch(`${appUrl}/api/webhooks/zernio`, {
      method: "GET",
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
  });
}

export async function POST(request: Request): Promise<Response> {
  if (!authorized(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
  warmZernioWebhook();
  try {
    const db = getServiceClient();
    const deadline = createDeadline();
    // T19: if Zernio is paused, alert the operator once and probe; resumes before sending.
    const platform = await handlePlatformPause({
      db,
      social: getSocialProvider,
      mailer: getMailer(),
      operatorEmail: process.env.OPERATOR_ALERT_EMAIL,
      appUrl: process.env.APP_URL ?? "",
      onResume: (pausedAt) => requestBackfillForAll(db, pausedAt),
    });
    const items = await processDueItems({ db, steps: getProductionSteps(), deadline });

    // Knowledge base entries without an embedding (new, edited, or a failed embed: T8).
    const llm = getLlmClientOrNull();
    const kb =
      llm && deadline.canStartItem()
        ? await embedPendingEntries({ db, llm }, { shouldContinue: deadline.canStartItem })
        : { embedded: 0, failed: 0 };

    // T14: posts still queued (after a pause, a rate limit or an unclear error). In mock mode no
    // post webhooks arrive, so due mock posts are settled as published here.
    const posts = await publishQueuedPosts({
      db,
      social: getSocialProvider,
      shouldContinue: () => deadline.remainingMs() > 15_000,
    });
    if (resolveSocialProviderMode(process.env) === "mock") await settleMockPosts(db);
    // Automations round 2 (9 Dec): a live post's own comment word becomes its Zernio automation.
    const postWords = await armPostWords({
      db,
      social: getSocialProvider,
      shouldContinue: () => deadline.remainingMs() > 15_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });
    // Posts Round 5: each repeat whose planned post has gone out gets its next one.
    const repeats = await scheduleRepeats({
      db,
      social: getSocialProvider,
      shouldContinue: () => deadline.remainingMs() > 15_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });

    // T16: hourly account health check (catches a missed disconnect webhook) and the comment
    // backfill after a connect, a recovery or a Zernio pause.
    const health = await checkAccountsHealth({
      db,
      social: getSocialProvider,
      shouldContinue: () => deadline.remainingMs() > 15_000,
    });
    const backfill = await backfillComments({
      db,
      social: getSocialProvider,
      shouldContinue: () => deadline.remainingMs() > 15_000,
    });
    // Teach redesign part 3 (decision 12): a disconnected account's automations stop; on
    // reconnect the ones that were on go back on (the webhook only stored the status).
    const accountAutomations = await syncAccountAutomations({
      db,
      social: getSocialProvider,
      shouldContinue: () => deadline.remainingMs() > 15_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });
    // First connect (19 Nov): the 30-day catch-up of comments and DMs, a slice per run.
    const catchUp = await runCatchUps({
      db,
      social: getSocialProvider,
      classifier: getClassifier(),
      shouldContinue: () => deadline.remainingMs() > 15_000,
    });
    // Weekly check-up (board "Your week", 26 Nov): Monday 7:00 AM business time, queued every
    // five minutes; then a slice of the queued check-ups (Monday's and Check now's).
    const weeklyQueued =
      new Date().getUTCMinutes() % 5 === 0
        ? await scheduleMondayChecks(db).catch((e: unknown) => {
            Sentry.captureException(e);
            return { error: true };
          })
        : null;
    const weekly = await runWeeklyChecks({
      db,
      social: getSocialProvider,
      classifier: getClassifier(),
      shouldContinue: () => deadline.remainingMs() > 20_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });
    // Walter's flow (decision 7): once a catch-up has read the account, the business info found
    // on it (profile, captions) is saved not checked. One AI call per first connect at most.
    const foundFacts = await findFactsAfterConnect({
      db,
      llm,
      social: getSocialProvider,
      shouldContinue: () => deadline.remainingMs() > 20_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });
    // Know the business faster (10 Dec): first connects the kick missed get their Google search,
    // websites waiting are read, and Google's details 30 days after a search are dropped.
    // One per run (staging QA, 10 Dec): a search can take ~20 s; the kick at connect does the rest.
    const listings = await findListingsAfterConnect(
      {
        db,
        places: getPlacesClient(),
        social: getSocialProvider,
        shouldContinue: () => deadline.remainingMs() > 20_000,
      },
      { limit: 1 },
    ).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });
    // One more try (11 Dec): a search that found nothing or was skipped retries once, in the
    // background, when the profiles or posts give new information within 14 days.
    const listingRetries = await retryListingsWithNewInfo(
      {
        db,
        places: getPlacesClient(),
        social: getSocialProvider,
        shouldContinue: () => deadline.remainingMs() > 25_000,
      },
      { limit: 1 },
    ).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });
    const websites = await readPendingWebsites({
      db,
      llm,
      fetch: getFetchDeps(),
      shouldContinue: () => deadline.remainingMs() > 25_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });
    // The reading screen waits for Google (11 Dec): an "Is this you?" left unanswered goes the
    // background way (one strong match to Business info "to check"), no prompt.
    const listingsSettled = await settleUnansweredListings(db).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });
    const googleDropped = await dropOldGoogleDetails(db).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });
    // First connect (20 Nov): catch-ups read and sorted get the reveal's drafts picked and their
    // top questions (one AI call each, cached).
    const catchUpFinish = await finishCatchUps({
      db,
      llm,
      shouldContinue: () => deadline.remainingMs() > 15_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });
    // Setup item G: the business profile right after a first connect (the catch-up kick does it
    // at once; this picks up the rest, e.g. accounts with no catch-up). One AI call per brand, ever.
    const connectProfiles = await buildProfileAfterConnect({
      db,
      llm,
      social: getSocialProvider,
      shouldContinue: () => deadline.remainingMs() > 20_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });
    // Step 3's business profile (board "Step 3 is a conversation with Waggle", 23 Nov): the
    // fallback once a read is sorted, only for brands the connect-time run didn't make one for.
    const businessProfiles = await buildBusinessProfiles({
      db,
      llm,
      social: getSocialProvider,
      shouldContinue: () => deadline.remainingMs() > 20_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });

    // T13: DMs about to lose their reply window, drafts waiting > 30 min, then the alert outbox
    // (escalations, leads, disconnects, nudges). Each sweep is cheap; delivery stops when time's up.
    // T42: Facebook Page reviews (no webhook), every few minutes per Page.
    const reviews = await pollFacebookReviews({
      db,
      social: getSocialProvider,
      shouldContinue: () => deadline.remainingMs() > 15_000,
    });

    // T48: analytics copies for a few due brands (hourly / weekly / daily parts). Each call is
    // started only with time left, so a slow Zernio never pushes the run past its limit.
    const analytics = await syncAnalytics({
      db,
      social: getSocialProvider,
      shouldContinue: () => deadline.remainingMs() > 25_000,
    });

    // Usage at cost (18 Nov): pay-per-use added to renewal invoices before Stripe charges them.
    // Yearly plans are charged their usage every month (T89 A3, 13 Dec): queued first.
    const yearlyMonths = await queueYearlyMonths(db).catch((e: unknown) => {
      Sentry.captureException(e);
      return 0;
    });
    const usageAtCost = await chargeUsageAtCost({
      db,
      stripe: getStripe(),
      social: getSocialProvider,
      shouldContinue: () => deadline.remainingMs() > 15_000,
    });

    // Referrals (23 Nov): a month off the next bill for each friend whose first payment went through.
    const referralRewards = await grantReferralRewards({
      db,
      stripe: getStripe(),
      shouldContinue: () => deadline.remainingMs() > 15_000,
    });

    // The free month's card check (30 Nov): no prepaid, a $1 hold released. Normally done on the
    // return from Checkout; this catches an Owner who closed the page first.
    const cardChecks = await checkPendingFreeMonthCards({
      db,
      stripe: getStripe(),
      shouldContinue: () => deadline.remainingMs() > 15_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });

    // A free month cancelled with extras waiting on its first bill: those pending items are
    // deleted, so they're never billed (30 Nov).
    const freeMonthExtras = await releaseCancelledFreeMonthExtras({
      db,
      stripe: getStripe(),
      shouldContinue: () => deadline.remainingMs() > 15_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });

    // Quiet accounts (4 Dec): setup's saved posts, scheduled once the stored plan is paid, however
    // the owner paid (onboarding fix 5), should nobody do it on the success page first.
    const nextPosts = await scheduleWantedPosts({
      db,
      social: getSocialProvider,
      shouldContinue: () => deadline.remainingMs() > 15_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });

    // Pricing Bible (24 Nov): the reminder before the first charge, queued by Stripe's
    // trial_will_end (3 days before), emailed to the Owner(s) once per subscription.
    const trialReminders = await sendTrialReminders({
      db,
      mailer: getMailer(),
      appUrl: process.env.APP_URL ?? "",
      shouldContinue: () => deadline.remainingMs() > 10_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });

    // Follow-ups for leads that went quiet (18 Nov): the owner's message, through Zernio Sequences.
    const followUps = await sendQuietLeadFollowUps({
      db,
      social: getSocialProvider,
      shouldContinue: () => deadline.remainingMs() > 15_000,
    });

    // T21: brands offboarded 3 months ago are deleted for good (Zernio clean-up first).
    const offboarding = await purgeDueBrands({
      db,
      social: getSocialProvider,
      shouldContinue: () => deadline.remainingMs() > 15_000,
    });

    // Free plan (19 Nov): organizations nobody used for 23 days get one warning, 30 days a
    // disconnect. Each organization at most once a day; off until staff switch it on.
    const idle = await sweepIdleOrgs({
      db,
      social: getSocialProvider,
      mailer: getMailer(),
      appUrl: process.env.APP_URL ?? "",
      shouldContinue: () => deadline.remainingMs() > 15_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });

    // No Free plan (30 Nov): a new organization's free month that ended unpaid keeps its accounts
    // for 3 days, then they're removed from Zernio (answers and history stay). Every 10 minutes.
    const freeMonths =
      new Date().getUTCMinutes() % 10 === 0
        ? await sweepEndedFreeMonths({
            db,
            social: getSocialProvider,
            shouldContinue: () => deadline.remainingMs() > 15_000,
          }).catch((e: unknown) => {
            Sentry.captureException(e);
            return { error: true };
          })
        : null;

    // MCP: the AI-assistant activity log keeps 90 days.
    const mcpCallsPruned = await pruneCalls(db, new Date());
    const dmWindowsEscalated = await escalateClosingDmWindows(db);
    const nudges = await enqueueDraftNudges(db);
    const alerts = await deliverPendingAlerts({
      db,
      mailer: getMailer(),
      appUrl: process.env.APP_URL ?? "",
      shouldContinue: () => deadline.remainingMs() > 10_000,
    });
    // CRM (features/crm): every 15 minutes queue inactive / usage events, then send the queue.
    const crmSweep =
      new Date().getUTCMinutes() % 15 === 0
        ? {
            inactive: await sweepInactive(db).catch((e: unknown) => {
              Sentry.captureException(e);
              return 0;
            }),
            usage: await sweepUsage(db).catch((e: unknown) => {
              Sentry.captureException(e);
              return 0;
            }),
            // Fix 1 (24 Nov): connects with no return after 2 hours are abandoned.
            abandonedConnects: await sweepAbandonedConnects(db).catch((e: unknown) => {
              Sentry.captureException(e);
              return 0;
            }),
            // Connect friction (15 Dec): one HighLevel nudge for a new owner who left without
            // connecting (after the abandoned sweep above, so a 2-hour-old try counts as abandoned).
            connectNudges: await queueConnectNudges(db).catch((e: unknown) => {
              Sentry.captureException(e);
              return 0;
            }),
          }
        : null;
    // 18 Dec: a sign-in nobody came back from in 5 minutes, in time for the send just below.
    const unfinishedConnects = await alertUnfinishedConnects(db).catch((e: unknown) => {
      Sentry.captureException(e);
      return 0;
    });
    const crm = await deliverCrmEvents({
      db,
      client: crmClient(),
      shouldContinue: () => deadline.remainingMs() > 8_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });
    // 18 Nov: the hourly / 2-hourly summaries that are due.
    const digests = await deliverDueDigests({
      db,
      mailer: getMailer(),
      appUrl: process.env.APP_URL ?? "",
      shouldContinue: () => deadline.remainingMs() > 8_000,
    });

    // First connect (20 Nov): the one "Waggle caught N new messages overnight" email, the
    // morning after an organization's first connect.
    const morningAfter = await sendMorningAfterEmails({
      db,
      mailer: getMailer(),
      appUrl: process.env.APP_URL ?? "",
      shouldContinue: () => deadline.remainingMs() > 8_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });

    // Quiet accounts (4 Dec): the one results email right after the read, quiet and new paths
    // only, behind QUIET_PATH_ENABLED.
    const resultsEmails = await sendResultsEmails({
      db,
      mailer: getMailer(),
      appUrl: process.env.APP_URL ?? "",
      shouldContinue: () => deadline.remainingMs() > 8_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });

    // Your day with Waggle (17 Dec): files left by a closed page or a stopped read are deleted.
    const dayFilesCleaned = await sweepDayFiles(db).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });

    // The Monday email to Owners, after each Monday check-up (never after Check now).
    const weeklyEmails = await sendWeeklyEmails({
      db,
      mailer: getMailer(),
      appUrl: process.env.APP_URL ?? "",
      shouldContinue: () => deadline.remainingMs() > 8_000,
    }).catch((e: unknown) => {
      Sentry.captureException(e);
      return { error: true };
    });

    return Response.json({
      postWords,
      weeklyQueued,
      weekly,
      weeklyEmails,
      crm,
      unfinishedConnects,
      morningAfter,
      resultsEmails,
      dayFilesCleaned,
      crmSweep,
      digests,
      ...items,
      kbEmbedded: kb.embedded,
      followUpsSent: followUps.sent,
      followUpsFailed: followUps.failed,
      usageAtCostAdded: usageAtCost.added,
      usageAtCostYearlyMonths: yearlyMonths,
      referralsCredited: referralRewards.credited,
      referralsBanked: referralRewards.banked,
      trialReminders,
      cardChecks,
      freeMonthExtras,
      nextPosts,
      kbEmbedFailed: kb.failed,
      dmWindowsEscalated,
      nudges,
      alerts,
      platform,
      posts,
      repeats,
      health,
      backfill,
      accountAutomations,
      catchUp,
      catchUpFinish,
      connectProfiles,
      businessProfiles,
      foundFacts,
      listings,
      listingRetries,
      listingsSettled,
      websites,
      googleDropped,
      reviews,
      analytics,
      mcpCallsPruned,
      offboarding,
      idle,
      freeMonths,
    });
  } catch (error) {
    // Visible in the Vercel logs even without Sentry. Our own error text only, never customer
    // message text (CLAUDE.md rule 10).
    console.error(
      "jobs/process failed:",
      error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 500) : "unknown error",
    );
    Sentry.captureException(error);
    return Response.json({ error: "processing failed" }, { status: 500 });
  }
}
