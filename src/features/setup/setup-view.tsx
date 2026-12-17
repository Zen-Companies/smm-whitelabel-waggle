import Link from "next/link";
import { redirect } from "next/navigation";
import { can } from "@/features/orgs";
import { loadKnowFaster, loadReadingHold } from "@/features/knowledge-base";
import { pullsPastDms } from "@/features/catch-up";
import { getCurrentTenant } from "@/features/tenants";
import { getSocialProvider } from "@/lib/social";
import { platformLabel } from "@/lib/social/platforms";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { nameBrandFromProfile } from "./brand-name-server";
import { orgOnFree, upgradeHref } from "@/features/billing";
import {
  askedAgo,
  bubbleWords,
  combsFilled,
  draftedLine,
  firstNameOnly,
  moreDmsLine,
  pickFirstReply,
} from "./card-first";
import { FirstReplyScreen } from "./first-reply-screen";
import { firstNameOf } from "./copy";
import { nextScreen, openScreen, setupEntry, stepsDone } from "./flow";
import { SetupChat } from "./setup-chat";
import { flowFactsOf, loadSetupData } from "./setup-data";
import { ReadingProvider } from "./reading-part";
import { StartingScan } from "./scan-view";
import { BackGuard } from "./back-guard";
import { Step2Story } from "./step2-story";
import { SetupFrame } from "./setup-shell";
import { PlatformMark } from "@/components/app/platform-mark";
import { ConnectingScreen } from "./connecting-screen";
import { ConnectProblemBox, TryAgain } from "./connect-step-parts";
import { HelpButton } from "@/features/feedback";
import type { ConnectProblem } from "./first-connect";
import { aiScreenToOpen, isAiScreen } from "./ai-flow";
import { TeachChoice } from "./ai-choice";
import { AiConnectScreen, AiPasteScreen, AiReviewScreen, loadTeachWay } from "./ai-screens";
import * as Sentry from "@sentry/nextjs";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import type { ServiceClient } from "@/lib/supabase/service";
import { postDays } from "./day-strip";
import { messagesUnknown, wantTag } from "./quiet-path";
import type { QuietScreen } from "./quiet-view";
import { loadAnswerQueue } from "./answer-queue";
import { loadConnected } from "./first-post-data";
import { waitingFinding } from "./engagement-path";
import { ensureReadPath, loadReadState } from "./read-answers";
import { isStartPath, type StartPath } from "./start-path";
import type { SetupData } from "./setup-data";
import { loadOnItsOwn, type OnItsOwnData } from "./on-its-own-data";
import { loadDayPost } from "./day/store";

// Setup steps 2 and 3 (Walter's flow, one screen at a time; boards approved 20 Nov), on the
// first-connect engine. Step 1 (Connect) is /welcome.

export async function SetupView({
  requested,
  connecting,
  problem = null,
  ai,
}: {
  requested: string | null;
  /** Connect your AI's open tab (?ai=claude). */
  ai?: string;
  connecting?: string;
  /** What a failed first connect came back with (23 Nov): said on the connecting screen. */
  problem?: ConnectProblem | null;
  /** Old links' "past the reading screen" (step 2 now reads in place): ignored. */
  go?: boolean;
}) {
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, "brand.settings")) {
    return (
      <main className="mx-auto w-full max-w-[640px] px-4 py-10">
        <h1 className="page-title">Setting up {tenant.name}</h1>
        <p className="text-ink-2 mt-2">
          An owner or admin sets this up. <Link href="/today">Go to Today</Link>
        </p>
      </main>
    );
  }
  const db = getServiceClient();
  const now = new Date();
  // Hotfix 8 Dec (owner: "the disconnection of context makes users confused"): once onboarding is
  // done, /setup never replays onboarding's screens. It opens the Worker Bee assistant ("Check
  // Waggle's answers") as an app screen, or Today when that's done too.
  const [{ data: ob }, { count: accounts }] = await Promise.all([
    db.from("tenants").select("onboarding_done_at, setup_done_at").eq("id", tenant.id).single(),
    db
      .from("social_accounts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .eq("status", "active"),
  ]);
  // Nothing connected (every account removed later): setup still starts at Connect.
  const inApp = quietPathEnabled() && !!ob?.onboarding_done_at && (accounts ?? 0) > 0;
  // Set up with your AI (9 Dec): Teach Waggle, Business info opens Connect your AI and its review
  // in the app too (not the choice, which is onboarding's).
  const aiInApp = isAiScreen(requested) && requested !== "teach";
  if (inApp && requested !== "chat" && requested !== "done" && !aiInApp) {
    redirect(ob?.setup_done_at ? "/today" : "/setup?screen=chat");
  }
  const [user, firstLoad, onFree] = await Promise.all([
    getCurrentUser(),
    loadSetupData(db, { tenantId: tenant.id, organizationId: tenant.organizationId, now }),
    orgOnFree(db, tenant.organizationId),
  ]);
  // Card-first (approved 30 Nov): started the free month with a card. The honeycomb, the first
  // real reply and the time-saved line are theirs; Free mode keeps setup as it was.
  const cardFirst = !onFree;
  let d = firstLoad;
  // Set up with your AI (approved 30 Nov): its screens open without a connected account too
  // (skipped or failed connecting: "Set up with your AI anyway").
  const aiAsked = isAiScreen(requested);
  if (!aiAsked && setupEntry({ connected: d.connected, connecting: !!connecting }) === "welcome") {
    redirect("/connect");
  }
  // Right after connect the brand is named from the best source (the exact page name, else the AI
  // profile's suggestion or the display name as a guess step 3 confirms). No name screen (24 Nov).
  if (d.namePending && d.connected) {
    const naming = await nameBrandFromProfile({ db, social: getSocialProvider }, tenant.id);
    if (naming.named) {
      d = await loadSetupData(db, {
        tenantId: tenant.id,
        organizationId: tenant.organizationId,
        now,
      });
    }
  }
  const firstName = firstNameOf(user.user_metadata?.full_name, user.email);
  const facts = flowFactsOf(d);
  const done = stepsDone({ connected: d.connected, saved: d.savedScreen, finished: d.finished });

  // Right after connecting: "Now teach Waggle your answers. How?", then the AI way's screens.
  // With QUIET_PATH_ENABLED (Walter's combined onboarding, live) setup never opens these by itself:
  // the way in is Teach Waggle, Business info's "Set up with your AI".
  if (d.connected || aiAsked) {
    const quiet = quietPathEnabled();
    const way = await loadTeachWay(db, tenant.id);
    const aiScreen = aiScreenToOpen({
      requested,
      teachWay: way.teachWay,
      reviewed: way.reviewed,
      finished: d.finished,
      savedScreen: d.savedScreen,
      auto: !quiet,
    });
    if (aiScreen) {
      const p = d.progress;
      // In the app (onboarding done): Business info is where it came from and where it goes back.
      const fromApp = d.finished || inApp;
      return (
        <SetupFrame
          step={3}
          done={done}
          wayOut={!fromApp && !quiet}
          back={
            quiet ? (
              <Link
                href="/teach/business-info"
                className="text-ink-2 hover:text-ink inline-flex min-h-11 items-center text-sm font-medium no-underline"
              >
                ← Business info
              </Link>
            ) : null
          }
        >
          {aiScreen === "teach" && (
            <TeachChoice
              connected={d.connected}
              platform={d.platform}
              found={p ? p.commentsFound + p.messagesFound : null}
              reading={!!p && p.phase !== "ready"}
            />
          )}
          {aiScreen === "ai" && <AiConnectScreen ai={ai} />}
          {aiScreen === "ai-review" && (
            <AiReviewScreen db={db} tenantId={tenant.id} finished={fromApp} />
          )}
          {aiScreen === "ai-paste" && (
            <AiPasteScreen
              db={db}
              tenantId={tenant.id}
              businessName={d.namePending ? null : d.brandName}
            />
          )}
        </SetupFrame>
      );
    }
  }

  // Signed in, the account is on its way (board "Setup, start to finish", approved 23 Nov): the
  // connecting screen checks by itself and opens step 2; a failed sign-in says why in place.
  if (!d.connected) {
    const platform = connecting ?? "";
    return (
      <SetupFrame step={1} done={done}>
        {/* Free's "accounts used" only comes back to /welcome, never here. */}
        {problem && problem.kind !== "free-full" ? (
          <ConnectProblemBox
            problem={problem}
            hasBrand
            finishHref={onFree ? "/catch-up" : "/today"}
          />
        ) : (
          <ConnectingScreen
            label={platformLabel(platform)}
            mark={<PlatformMark platform={platform} size={44} />}
            retry={platform ? <TryAgain platform={platform} hasBrand /> : null}
            help={<HelpButton className="action-link font-semibold">Get help</HelpButton>}
          />
        )}
      </SetupFrame>
    );
  }

  // The first real reply (card-first): the newest missed DM Waggle wrote a reply for that can still
  // be answered, else a comment. None (or nobody here may send): the screen is skipped.
  const first =
    cardFirst && !d.finished && can(tenant.role, "replies.approve")
      ? pickFirstReply([...d.batches.money, ...d.batches.rest])
      : null;
  const savedLine = cardFirst ? draftedLine(d.replies.drafted) : null;
  if (requested === "first" && first) {
    const r = first.reply;
    const name = firstNameOnly(r.author);
    return (
      <SetupFrame step={3} done={done} combs={combsFilled("first")} note={savedLine}>
        <FirstReplyScreen
          name={name}
          ago={askedAgo(r.receivedAt, now)}
          message={r.text}
          reply={r.reply}
          pair={`${r.itemId}:${r.draftId}`}
          more={moreDmsLine(first.moreDms)}
        />
      </SetupFrame>
    );
  }

  const screen = openScreen({
    requested: requested === "first" ? "chat" : requested,
    saved: d.savedScreen,
    facts,
  });
  const after = nextScreen(screen, facts);

  // Step 2: the reading, then one Results card (board "Replica update", approved 23 Nov). One
  // screen, "missed"; old links to its parts (wanted, replies) open the results.
  if (screen === "missed") {
    const p = d.progress;
    const handle = p?.handle ? `@${p.handle.replace(/^@/, "")}` : d.platform;
    // Connected moments ago, its read on its way: show reading and look again until it starts.
    // Onboarding P4 (owner, 11 Dec): it is the reading screen (S13) itself, in the same frame, so
    // nothing visibly swaps when the read starts.
    if (!p && d.startingRead) {
      return (
        <SetupFrame
          step={2}
          done={done}
          wide={onFree && can(tenant.role, "replies.approve")}
          combs={cardFirst ? combsFilled("reading") : null}
        >
          <StartingScan
            platformId={d.platformId}
            platform={d.platform}
            handle={d.handle ?? d.platform}
          />
          {/* The Back rule's exceptions 2 and 5: no Back into the platform's sign-in. */}
          <BackGuard to="/connect" />
        </SetupFrame>
      );
    }
    // Quiet accounts (board approved 4 Dec): Worker Bee's questions while Waggle reads, the path
    // saved once the read is done, and, behind QUIET_PATH_ENABLED, "Your page is quiet".
    const [read, know, readingHold, dayPost] = await Promise.all([
      quietRead(db, {
        tenantId: tenant.id,
        organizationId: tenant.organizationId,
        d,
        now,
        onFree,
      }),
      // Know the business faster (10 Dec); it never blocks the page. Also once the read is done
      // (onboarding PA, 11 Dec): a question still open keeps the reading screen, and its answer
      // (Search again's new card, the website) must show. Only the reading screen shows it.
      p
        ? loadKnowFaster(db, tenant.id, p.platform).catch((e: unknown) => {
            Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "know_faster" } });
            return null;
          })
        : null,
      // The reading screen waits for the Google search (owner, 11 Dec), from the server's state
      // (the read's ready_at and the listing), as the poll does: a reload holds the same way.
      p
        ? loadReadingHold(db, tenant.id, p.readyAt ?? null, now).catch((e: unknown) => {
            Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "reading_hold" } });
            return null;
          })
        : null,
      // The post approved in Your day with Waggle (17 Dec); its screens are the quiet path's.
      quietPathEnabled() && can(tenant.role, "posts.write") ? loadDayPost(db, tenant.id) : null,
    ]);
    const hold = readingHold?.hold ?? "go";
    return (
      <SetupFrame
        step={2}
        done={done}
        wide={onFree && can(tenant.role, "replies.approve") && !read.quiet}
        combs={cardFirst ? combsFilled("reading") : null}
      >
        {/* The Back rule's exceptions 2 and 5 (onboarding P9): after connecting, the browser's
            Back never reopens the platform's sign-in; it goes to Connect. */}
        {!inApp && <BackGuard to="/connect" />}
        {/* Around the story: the reading goes on whichever scene shows. */}
        <ReadingProvider initial={p} days={d.strip} hold={hold}>
          <Step2Story
            firstName={firstName}
            brandName={d.namePending ? null : d.brandName}
            platform={d.platform}
            handle={handle}
            progress={p}
            readBefore={d.readBefore}
            readAgain={d.readAgain}
            pastDms={!!p && pullsPastDms(p.platform)}
            dmAccessMissing={p?.dmAccessMissing ?? false}
            locked={d.missed.lostDms}
            lockedSpam={d.missed.lockedSpam}
            closeToday={d.missed.closeToday}
            dmsOpen={d.missed.dmsOpen}
            commentsOpen={d.missed.commentsOpen}
            reviewsOpen={d.missed.reviewsOpen}
            replies={[...d.batches.money, ...d.batches.rest].filter((r) => !r.approved).length}
            needYou={d.waiting.length}
            // Free full: the chip opens the Solo pop-up for that platform on this page.
            more={d.more.map((m) => ({
              platform: m.platform,
              label: m.label,
              upgradeHref: m.upgrade
                ? upgradeHref("accounts", `/setup?platform=${encodeURIComponent(m.platform)}`)
                : null,
            }))}
            days={d.strip}
            now={now.toISOString()}
            into3={after ?? "chat"}
            firstReply={!!first}
            bubbles={cardFirst ? bubbleWords(d.wanted.topics) : null}
            // Free is back (1 Dec): the merged screen, answered one at a time on /missed/answer.
            freeAsk={
              onFree && can(tenant.role, "replies.approve")
                ? {
                    waiting:
                      (pullsPastDms(p?.platform ?? "") ? d.missed.closeToday : d.missed.dmsOpen) +
                      d.missed.commentsOpen,
                  }
                : null
            }
            atResults={requested === "wanted" || requested === "replies"}
            choice={read.choice}
            quiet={read.quiet}
            onItsOwn={read.onItsOwn ?? null}
            know={know}
            hold={hold}
            dayPost={
              dayPost && { text: dayPost.text, photo: dayPost.photo, things: dayPost.things }
            }
          />
        </ReadingProvider>
      </SetupFrame>
    );
  }

  // Step 3 is a conversation with Waggle (board approved 23 Nov): one thread, and its end.
  if (screen === "chat" || (requested === "done" && d.finished)) {
    // Step 2's "Skip for now" finished setup without step 3: the chat is never shown. Only once
    // onboarding is done (staging QA, 10 Dec): before, the onboarding gate sent the Inbox straight
    // back here, endlessly; the chat's end card then offers the way out instead.
    if (
      d.finished &&
      d.chat.saved.skippedAnswers &&
      (ob?.onboarding_done_at || !quietPathEnabled())
    ) {
      redirect("/inbox");
    }
    const saved =
      d.finished && !d.chat.saved.mode ? { ...d.chat.saved, mode: d.replyMode } : d.chat.saved;
    return (
      <SetupFrame
        step={3}
        done={done}
        wayOut={!inApp && !d.finished}
        combs={!inApp && cardFirst ? combsFilled(d.finished ? "done" : "answers") : null}
        note={savedLine}
        back={
          inApp ? (
            <Link
              href="/today"
              className="text-ink-2 hover:text-ink inline-flex min-h-11 items-center text-sm font-medium no-underline"
            >
              ← Today
            </Link>
          ) : null
        }
      >
        <SetupChat
          cardFirst={cardFirst}
          firstName={firstName}
          brandName={d.brandName}
          namePending={d.namePending}
          nameTag={d.nameTag}
          tenantId={tenant.id}
          platformWord={d.platform}
          saved={saved}
          log={d.chat.log}
          kind={d.chat.kind}
          kindWords={d.chat.kindWords}
          facts={d.chat.facts}
          known={d.chat.known}
          answers={d.chat.answers}
          replies={[...d.batches.money, ...d.batches.rest]}
          unchecked={d.unchecked}
          writing={d.replies.writing}
          outOfReplies={d.replies.outOfReplies}
          readBefore={d.readBefore}
          waiting={d.waiting}
          autoAllowed={d.autoAllowed}
          topics={d.askFirst}
          custom={d.askFirstCustom}
          suggested={d.chat.suggested}
          urgent={d.chat.urgent}
          wanted={d.wanted.topics.map((t) => ({ label: t.label, count: t.count, muted: t.muted }))}
          buyers={d.wanted.count}
          finished={d.finished}
          onboardingOpen={quietPathEnabled() && d.finished && !ob?.onboarding_done_at}
          canSend={can(tenant.role, "replies.approve")}
        />
      </SetupFrame>
    );
  }

  // Every screen opens as step 2's story or step 3's chat (old ones included).
  redirect("/setup");
}

/**
 * What step 2 needs after a fresh read (not one read before): the owner's pick after the scan
 * (combined onboarding, 5 Dec; with QUIET_PATH_ENABLED, since engagement opens the quiet path's
 * screens) and, for engagement, "What Waggle found". The read's path (busy, quiet or new) is still
 * saved from the data here, so the results email goes out as before. Never breaks the page: a
 * failure leaves today's screens (ids only to Sentry).
 */
async function quietRead(
  db: ServiceClient,
  input: { tenantId: string; organizationId: string; d: SetupData; now: Date; onFree: boolean },
): Promise<{
  quiet: QuietScreen | null;
  choice: { startPath: StartPath | null; homeHref: string } | null;
  /** Automations round 2 (9 Dec): "Waggle can do these on its own", until answered. */
  onItsOwn?: OnItsOwnData | null;
}> {
  const { d, now } = input;
  const p = d.progress;
  // Read before elsewhere (owner, 7 Dec): no numbers, but the owner still picks where to start
  // (Walter's choice), so the screen isn't a dead end.
  // "Get on top of my DMs" picked here stays in onboarding (owner, 10 Dec): the saved pick opens
  // 5a again after a reload, so it's read too.
  if (d.readBefore) {
    if (!quietPathEnabled()) return { quiet: null, choice: null };
    const startPath = await loadStartPath(db, input.tenantId).catch(() => null);
    return {
      quiet: null,
      choice: { startPath, homeHref: input.onFree ? "/catch-up" : "/today" },
    };
  }
  if (!p) return { quiet: null, choice: null };
  try {
    const enabled = quietPathEnabled();
    const [state, startPath] = await Promise.all([
      loadReadState(db, input.tenantId),
      loadStartPath(db, input.tenantId),
    ]);
    // Free's home is What's waiting; with a plan, Today.
    const choice = enabled ? { startPath, homeHref: input.onFree ? "/catch-up" : "/today" } : null;
    if (p.phase === "reading") return { quiet: null, choice };
    // Automations round 2 (approved 9 Dec): shown after the choice, on both paths. A failure only
    // skips the screen.
    // M3 (owner, 11 Dec): on every plan, a business without a card too (automations are free).
    const onItsOwn = enabled
      ? await loadOnItsOwn(db, {
          tenantId: input.tenantId,
          progress: p,
          businessName: d.namePending ? null : d.brandName,
        }).catch((err: unknown) => {
          Sentry.captureException(err, {
            extra: { tenantId: input.tenantId, step: "on_its_own" },
          });
          return null;
        })
      : null;
    const messages = p.commentsFound + p.messagesFound;
    const postsFound = p.postsFound ?? null;
    const path = await ensureReadPath(
      db,
      { tenantId: input.tenantId, organizationId: input.organizationId, actor: "system" },
      { messages, postsFound, readOk: !p.readFailed, messagesUnknown: messagesUnknown(p) },
      now,
    );
    // Onboarding fix 4: no path yet while Instagram keeps the messages private (step 2 shows "We
    // couldn't read your messages") or the same read is reading them.
    if (!path || !enabled) return { quiet: null, choice, onItsOwn };
    // A busy page shows its engagement screen only once the owner picks it.
    if (path === "busy" && startPath !== "engagement") return { quiet: null, choice, onItsOwn };
    const { tag, guessed } = wantTag(state.answers, {
      postsFound,
      messagesFound: messages,
      followers: null,
    });
    // Part 3 (Q1): what can still be answered now, and every place connected ("Only on …").
    const [queue, accounts] = await Promise.all([
      loadAnswerQueue(db, input.tenantId, now),
      loadConnected(db, input.tenantId),
    ]);
    return {
      choice,
      onItsOwn,
      quiet: {
        path: path === "new" ? "new" : "quiet",
        busy: path === "busy",
        tag,
        guessed,
        brandName: d.namePending ? null : d.brandName,
        postsFound,
        postDays: postDays(p.postTimes ?? [], now),
        messageDays: d.strip.map((day) => day.dms + day.comments),
        messages,
        platformId: p.platform,
        platform: d.platform,
        handle: p.handle ? `@${p.handle.replace(/^@/, "")}` : null,
        connected: [...new Set(accounts.map((a) => a.platform))],
        waitingNow: waitingFinding(
          queue.map((q) => ({ receivedAt: q.receivedAt, text: q.text, hasDraft: !!q.draft })),
          now,
        ),
      },
    };
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId: input.tenantId, step: "quiet_read" } });
    return { quiet: null, choice: null };
  }
}

/** The owner's pick after the scan (tenants.start_path), or null before they pick. */
async function loadStartPath(db: ServiceClient, tenantId: string): Promise<StartPath | null> {
  const { data, error } = await db.from("tenants").select("start_path").eq("id", tenantId).single();
  if (error) throw new Error(`tenants start_path lookup failed: ${error.message}`);
  return isStartPath(data.start_path) ? data.start_path : null;
}
