"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { Clock, Lock, MessageCircle, Plus, Star } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
// Straight to the server action module, not the accounts barrel (it re-exports server-only code).
import { connectAccount } from "@/features/accounts/actions";
import type { CatchUpProgress } from "@/features/catch-up/reveal-data";
import type { StripDay } from "./day-strip";
import { DayStripView } from "./day-strip-view";
import type { SetupScreen } from "./flow";
import { ConnectSubmit } from "./connect-pending";
import { ReadingPart, useReading } from "./reading-part";
import type { DayPost } from "./day/post-card";
import { ChoiceCard, NoReadChoice, NothingToCatchUp, ScanLoader, ScanTop } from "./scan-view";
import { OnboardingSteps } from "./onboarding-steps";
import { SetupLoading } from "@/components/app/setup-loading";
import { dmsLanding, type StartPath } from "./start-path";
import { skipSetupAnswers } from "./actions";
import { ExitLink } from "./exit-link";
import { MarkMissedSeen } from "./missed-seen";
import { MissedDms } from "./missed-dms";
import { ReadAgainCard } from "./read-again";
import { resultsProgress, type ReadAgain } from "./reading";
import { BeeDivider } from "./bee-divider";
import { AddPlatformButton, MoreAccounts } from "./more-accounts";
import { TrustBadge } from "./trust-badge";
import { WaggleHandles } from "./waggle-handles";
import { PRIMARY, QUIET, ScreenButton, ScreenTitle } from "./setup-frame";
import { messagesOffShown, resultsGate } from "./quiet-path";
import { MessagesOffView, MessagesReadingView } from "./messages-off";
import { QuietView, type QuietScreen } from "./quiet-view";
import type { OnItsOwnData } from "./on-its-own-data";
import type { KnowFasterView } from "@/features/knowledge-base/know-faster-data";
import type { ListingHold } from "@/features/knowledge-base/listing-hold";
import { OnItsOwnView, SwitchedOnLine } from "./on-its-own-view";
import {
  answerableLine,
  bandDelays,
  currentScene,
  lockedSpamLine,
  resultsFooter,
  RESULTS_FOOTER_COPY,
  resultTiles,
  showsLocked,
  startStory,
  storyScenes,
  storyStep,
  TICK_MS,
  type Scene,
  type StoryFacts,
  type TileKind,
} from "./story";

// Step 2 (board "Replica update", approved 23 Nov): the reading plays while Waggle reads (with
// pause and Skip), then the 30-day strip and one Results card: red for the DMs Meta locked (its
// 24-hour rule one tap away), green for what can still be answered, the places Waggle didn't check,
// and one question whenever there's something to answer: Yes goes on to step 3's chat; Skip for
// now finishes setup with safe defaults (skipSetupAnswers) and the replies wait in the Inbox.

/** A place Waggle didn't check: connect it here, or (Free full) open the Solo pop-up. */
export interface MorePlace {
  platform: string;
  label: string;
  /** Free with its account used: where the chip goes (the pop-up on this page). */
  upgradeHref: string | null;
}

export interface Step2StoryProps {
  firstName: string;
  /** Null while the business has no name yet (step 3 asks it): "On your Instagram". */
  brandName: string | null;
  platform: string;
  /** "@sunnyside", else the platform. */
  handle: string;
  progress: CatchUpProgress | null;
  readBefore: string | null;
  /** Onboarding fix 6: where it was read, and Read the last 30 days again. */
  readAgain?: ReadAgain | null;
  pastDms: boolean;
  dmAccessMissing: boolean;
  locked: number;
  /** Of the locked DMs, those that looked like spam (a small line in the red band). */
  lockedSpam: number;
  closeToday: number;
  dmsOpen: number;
  commentsOpen: number;
  reviewsOpen: number;
  /** Replies Waggle wrote that wait for the owner's OK. */
  replies: number;
  /** Customers Waggle couldn't answer on its own. */
  needYou: number;
  more: MorePlace[];
  days: StripDay[];
  /** ISO time the page was rendered. */
  now: string;
  /** Where "Yes, answer them now" goes: step 3's chat. */
  into3: SetupScreen;
  /** Open on the results (an old ?screen=wanted|replies link). */
  atResults: boolean;
  /** Card-first (30 Nov): a first real reply waits, so Yes opens it (/setup?screen=first). */
  firstReply?: boolean;
  /** Card-first: the topics drifting into the honeycomb while Waggle reads; null: none. */
  bubbles?: string[] | null;
  /**
   * Free is back (board "The whole Free flow", approved 1 Dec): the merged screen. No 30-day
   * strip, the + chips go to /plan, and the buttons are "Answer these N now" (one at a time) and
   * "Skip, add another account". `waiting`: what can still be answered.
   */
  freeAsk?: { waiting: number } | null;
  /**
   * Combined onboarding (5 Dec): after a fresh read, "Here's what Waggle found" and the owner's
   * pick (null until picked), and where 5a's "Go to my home" goes. Null: today's results (no
   * fresh read, or QUIET_PATH_ENABLED off, since engagement opens the quiet path's screens).
   */
  choice?: { startPath: StartPath | null; homeHref: string } | null;
  /**
   * Quiet accounts, step 1 (behind QUIET_PATH_ENABLED): "Your page is quiet" replaces the results
   * when the read found fewer than 5 messages. Null: today's results.
   */
  quiet?: QuietScreen | null;
  /**
   * Automations round 2 (approved 9 Dec): "Waggle can do these on its own", after the choice on
   * both paths, until the owner answers it. Null: skipped (answered, or nothing fits).
   */
  onItsOwn?: OnItsOwnData | null;
  /**
   * Know the business faster (board RKnowFaster, 10 Dec): while reading, "Is this you?", the
   * website question and "What Waggle knows so far". Null: nothing to show.
   */
  know?: KnowFasterView | null;
  /**
   * The reading screen waits for the Google search (owner, 11 Dec): the server's hold when the
   * page was rendered (listing-hold.ts). The poll fetches the page again when it moves.
   */
  hold?: ListingHold;
  /** Your day with Waggle (17 Dec): the approved post, waiting on the results. Null: none. */
  dayPost?: DayPost | null;
}

const REDUCE = "(prefers-reduced-motion: reduce)";
const subscribeMotion = (cb: () => void) => {
  const m = window.matchMedia(REDUCE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
/** Chips before "+N more". */
const CHIPS_SHOWN = 3;

export function Step2Story(props: Step2StoryProps) {
  const live = useReading();
  const p = live?.progress ?? props.progress;
  const days = live?.days ?? props.days;
  const reading = !!p && p.phase !== "ready";
  const reduced = useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(REDUCE).matches,
    () => false,
  );

  const [state, dispatch] = useReducer(storyStep, undefined, () =>
    startStory(storyScenes(storyFactsOf(props, reading)), props.atResults),
  );

  // Combined onboarding (5 Dec): the loader holds until the read is done (no questions, no fixed
  // wait), then the results show.
  const scenes = useMemo(() => storyScenes(storyFactsOf(props, reading)), [props, reading]);

  // Reduced motion keeps the loader (still) while reading, and skips it once read.
  const shown: Scene = reduced && !reading ? "results" : currentScene(scenes, state.at);
  // Onboarding PA (owner, 11 Dec): a question open on the reading screen when the read finishes
  // keeps the screen ("Your results are ready") until it's answered or put off with Not now.
  const [questionOpen, setQuestionOpen] = useState(false);
  // Answered or put off (Not now) on this visit: a reload asks again (PA).
  const [questionPutOff, setQuestionPutOff] = useState(false);
  const wasOpen = useRef(false);
  const onQuestion = useCallback((open: boolean) => {
    if (wasOpen.current && !open) setQuestionPutOff(true);
    wasOpen.current = open;
    setQuestionOpen(open);
  }, []);
  // The reading screen waits for the Google search (owner, 11 Dec), as the server says: an
  // "asking" with no card to show (the questions failed to load) never holds the screen.
  const hold = props.hold ?? "go";
  const listing: ListingHold = hold === "asking" && !props.know?.ask ? "go" : hold;
  const gate = resultsGate({ readDone: !reading, questionOpen, listing, questionPutOff });
  const running = shown !== "results" && !state.paused;

  useEffect(() => {
    if (!running) return;
    const id = setInterval(
      () => dispatch({ type: "tick", ms: TICK_MS, scenes, holding: reading }),
      TICK_MS,
    );
    return () => clearInterval(id);
  }, [running, scenes, reading]);

  // Onboarding fix 4: once the messages read is over, the server decides the sort: refresh once.
  const router = useRouter();
  const rereading = !!p?.messagesRereading;
  const wasRereading = useRef(rereading);
  useEffect(() => {
    if (wasRereading.current && !rereading) router.refresh();
    wasRereading.current = rereading;
  }, [rereading, router]);

  const strip =
    reading && p ? (
      <ReadingPart initial={p} handle={props.handle} days={days} now={props.now} />
    ) : (
      <DayStripView days={days} now={props.now} />
    );

  if (rereading && p) {
    return (
      <div className="flex flex-1 flex-col gap-3.5">
        <MessagesReadingView progress={p} />
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-3.5">
      {(shown === "reading" || gate === "ready" || gate === "holding") && p ? (
        // Walter's Scan (combined onboarding, 5 Dec): the step bar, the waggle-dance loader with
        // its rotating lines, and our number tiles counting up. One narrow column.
        <div className="mx-auto flex w-full max-w-[608px] flex-col gap-4">
          <ScanTop platformId={p.platform} platform={props.platform} />
          <ScanLoader
            initial={p}
            platform={props.platform}
            handle={props.handle}
            know={props.know}
            ready={gate === "ready"}
            onQuestion={onQuestion}
          />
        </div>
      ) : (
        <div className="part-in flex flex-col gap-3.5">
          <Results props={props} strip={strip} reading={reading} />
        </div>
      )}
    </div>
  );
}

/** "Your page is quiet"'s Skip: Free adds another account, others go on to step 3. */
function QuietSkip({ props }: { props: Step2StoryProps }) {
  // Part 3: Skip on Q1 opens Q1a "Pick up where you left off" (Free's home, /catch-up).
  // Free's Skip goes home, so it's a way out (owner, 10 Dec: Go to my home ends onboarding); as a
  // plain link the onboarding gate would bring them straight back here.
  return props.freeAsk ? (
    <ExitLink how="go_home" to="/catch-up" className={SKIP}>
      Skip
    </ExitLink>
  ) : (
    <ScreenButton to={props.into3} className={SKIP}>
      Skip
    </ScreenButton>
  );
}

function Results({
  props,
  strip,
  reading,
}: {
  props: Step2StoryProps;
  strip: ReactNode;
  reading: boolean;
}) {
  // A pick shows its path at once; the page's own (saved) pick follows on the refresh.
  const [picked, setPicked] = useState<StartPath | null>(null);
  // "Skip, use what's new from now" under Read again (owner, 7 Dec).
  const [skippedReread, setSkippedReread] = useState(false);
  // Automations round 2: answered here (how many were switched on), before the refresh.
  const [decided, setDecided] = useState<number | null>(null);
  // Onboarding P3: the numbers from the same "done" check that switched the screen, never the
  // page's older copy for a moment.
  const p = resultsProgress(useReading()?.progress, props.progress);
  // Onboarding fix 4: Instagram kept the messages private: not "quiet" on comments alone. The
  // third result of the scan (combined onboarding, 5 Dec), under the step bar.
  if (!props.readBefore && p && messagesOffShown(p)) {
    return (
      <div className="mx-auto flex w-full max-w-[608px] flex-col gap-4">
        <ScanTop platformId={p.platform} platform={props.platform} />
        <MessagesOffView />
      </div>
    );
  }
  // Combined onboarding (5 Dec): the owner picks where to start, then that path opens.
  if (props.choice && !props.readBefore && p && !reading) {
    const path = props.choice.startPath ?? picked;
    if (!path) {
      return (
        <div className="mx-auto flex w-full max-w-[608px] flex-col gap-4">
          <ScanTop platformId={p.platform} platform={props.platform} />
          <ChoiceCard
            progress={p}
            platform={props.platform}
            brandName={props.brandName}
            dayPost={props.dayPost}
            onPicked={setPicked}
          />
        </div>
      );
    }
    // Automations round 2 (approved 9 Dec): "Waggle can do these on its own", then the path.
    if (props.onItsOwn && decided === null) {
      return (
        <OnItsOwnView
          screen={props.onItsOwn.screen}
          accountId={props.onItsOwn.accountId}
          top={<ScanTop platformId={p.platform} platform={props.platform} />}
          onDone={setDecided}
        />
      );
    }
    // "✓ 2 automations are on" on the next screen (unchanged from here).
    const onLine = decided ? <SwitchedOnLine on={decided} /> : null;
    if (path === "dms" && dmsLanding(p.waiting) === "nothing") {
      return (
        <div className="mx-auto flex w-full max-w-[608px] flex-1 flex-col gap-4">
          <ScanTop platformId={p.platform} platform={props.platform} third="Answer them" />
          {onLine}
          {props.freeAsk && <MarkMissedSeen waiting={p.waiting} visit="first" />}
          <NothingToCatchUp
            progress={p}
            platform={props.platform}
            homeHref={props.choice.homeHref}
            dayPost={props.dayPost}
          />
        </div>
      );
    }
    if (path === "engagement" && props.quiet) {
      return (
        <>
          {onLine}
          <QuietView screen={props.quiet} skip={<QuietSkip props={props} />} fromChoice />
        </>
      );
    }
    // Picked engagement, its screen still on the way (the page loads it again with the pick):
    // the loading bee, never the older results flashing first (owner, 7 Dec).
    if (path === "engagement" && !props.choice.startPath) {
      return (
        <div className="mx-auto flex w-full max-w-[608px] flex-1 flex-col gap-4">
          <ScanTop platformId={p.platform} platform={props.platform} />
          {onLine}
          <SetupLoading />
        </div>
      );
    }
    // DMs with 5 or more waiting: Walter's 5 What you missed (combined onboarding, part 2).
    if (path === "dms") {
      return (
        <>
          {onLine}
          <MissedDms
            firstName={props.firstName}
            brandName={props.brandName}
            platformId={p.platform}
            platform={props.platform}
            locked={props.locked}
            dms={props.pastDms ? props.closeToday : props.dmsOpen}
            comments={props.commentsOpen}
            closeToday={props.pastDms}
            more={props.more}
            onFree={!!props.freeAsk}
          />
        </>
      );
    }
  }
  if (props.quiet && !props.choice && !props.readBefore && props.progress) {
    return <QuietView screen={props.quiet} skip={<QuietSkip props={props} />} />;
  }
  // Read before elsewhere, combined flow on (owner, 7 Dec): read it again (the scan, then the
  // choice with numbers), or skip to Walter's choice without numbers. Never a dead end.
  if (props.readBefore && props.choice) {
    // "Get on top of my DMs" (owner, 10 Dec): stays in onboarding on 5a, as a DMs pick with little
    // waiting does, in its read-before form (nothing was read, so no numbers).
    if ((props.choice.startPath ?? picked) === "dms") {
      return (
        <div className="mx-auto flex w-full max-w-[608px] flex-1 flex-col gap-4">
          <OnboardingSteps current={2} />
          <NothingToCatchUp
            progress={null}
            platform={props.platform}
            homeHref={props.choice.homeHref}
            dayPost={props.dayPost}
          />
        </div>
      );
    }
    const again = props.readAgain;
    const line = again
      ? `${again.line} New messages land in your Inbox from now on.`
      : `${props.readBefore} was connected before, so its past messages aren’t read again. New messages land in your Inbox from now on.`;
    const canRead = again && again.kind !== "wait";
    if (canRead && !skippedReread) {
      return (
        <div className="mx-auto flex w-full max-w-[608px] flex-col gap-4">
          <OnboardingSteps current={2} />
          <ScreenTitle title="Waggle already read this account’s last 30 days" sub={line} />
          <ReadAgainCard readAgain={again} />
          <button
            type="button"
            onClick={() => setSkippedReread(true)}
            className={cn(QUIET, "self-center")}
          >
            Skip, use what’s new from now
          </button>
        </div>
      );
    }
    return (
      <div className="mx-auto flex w-full max-w-[608px] flex-col gap-4">
        <OnboardingSteps current={2} />
        <NoReadChoice
          onDms={() => setPicked("dms")}
          top={
            <>
              <p className="text-ink-2 text-[14px]">{line}</p>
              {again?.kind === "wait" && <ReadAgainCard readAgain={again} />}
            </>
          }
        />
      </div>
    );
  }
  if (props.readBefore || !props.progress) {
    return (
      <>
        <ScreenTitle
          title={
            props.readBefore
              ? "Waggle already read this account’s last 30 days"
              : `${props.firstName}, here’s your last 30 days`
          }
          sub={
            props.readBefore
              ? props.readAgain
                ? `${props.readAgain.line} New messages land in your Inbox from now on.`
                : `${props.readBefore} was connected before, so its past messages aren’t read again. New messages land in your Inbox from now on.`
              : `Waggle reads the last 30 days on Instagram and Facebook. New ${props.platform} messages land in your Inbox from now on.`
          }
        />
        {props.readBefore && props.readAgain && <ReadAgainCard readAgain={props.readAgain} />}
        {props.freeAsk ? (
          <>
            <MoreAccounts platform={props.platform} more={props.more} />
            <FreeAsk waiting={props.freeAsk.waiting} more={props.more} />
          </>
        ) : (
          <>
            <Chips props={props} />
            <AskRow
              firstReply={props.firstReply ?? false}
              into3={props.into3}
              footer={resultsFooter(storyFactsOf(props, reading))}
              className="card"
            />
          </>
        )}
      </>
    );
  }

  const f = storyFactsOf(props, reading);
  const locked = showsLocked(f);
  const tiles = resultTiles(f);
  const delay = bandDelays(locked);
  const footer = resultsFooter(f);
  const chips = props.more.length > 0;

  // Free (board "The Free flow, screen by screen", 5, approved 2 Dec): catch-up's look. On a
  // computer, what was missed on the left with the buttons under it, the pitch and what Waggle does
  // on the right, the bee's trail between; a phone reads it top to bottom, buttons last.
  if (props.freeAsk) {
    return (
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:gap-x-8 md:gap-y-4">
        <div className="flex min-w-0 flex-col gap-3.5 md:col-start-1 md:row-start-1">
          <div className="flex flex-col gap-1">
            <span className="font-display text-honey-text text-[13px] font-bold tracking-[0.12em] uppercase">
              Results
            </span>
            <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
              {props.firstName}, here’s what you missed in the last 30 days
            </h1>
            <p className="text-ink-2 text-[14px]">
              On {props.brandName ? `${props.brandName}’s` : "your"} {props.platform}.
            </p>
          </div>
          {props.dmAccessMissing && (
            <p className="text-ink-3 text-sm">
              Waggle couldn’t read your {props.platform} messages, only comments.
            </p>
          )}
          {locked || tiles.length > 0 ? (
            <div className="border-line bg-surface flex flex-col overflow-hidden rounded-2xl border">
              {locked && (
                <LockedBand n={props.locked} spam={props.lockedSpam} platform={props.platform} />
              )}
              {tiles.length > 0 && (
                <div
                  className="part-in bg-success-soft flex flex-col gap-3 p-4"
                  style={{ animationDelay: `${delay.green}ms` }}
                >
                  <p className="text-success text-[15px] font-semibold">{answerableLine(f)}</p>
                  <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {tiles.map((t) => (
                      <ResultTile
                        key={t.kind}
                        kind={t.kind}
                        platform={props.progress?.platform ?? null}
                        platformLabel={props.platform}
                        n={t.n}
                        text={t.text}
                        note={t.note}
                      />
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <p className="border-success/30 bg-success-soft text-success rounded-2xl border px-4 py-3 text-sm font-medium">
              ✓ Nothing waiting on your {props.platform}.
            </p>
          )}
        </div>
        <div className="md:col-start-2 md:row-span-2 md:row-start-1 md:flex">
          <BeeDivider />
        </div>
        <div
          className="part-in flex min-w-0 flex-col gap-5 md:col-start-3 md:row-span-2 md:row-start-1 md:pt-1"
          style={{ animationDelay: `${delay.chips}ms` }}
        >
          <MoreAccounts platform={props.platform} more={props.more} />
          <WaggleHandles />
          {/* Febron, 2 Dec (the pinned bar felt patched on): the buttons and the badge close the
              right column, what Waggle does and what to do now, above the fold on a computer
              and the left column untouched. A phone reads it all and ends on them, as before. */}
          <div className="part-in pt-1" style={{ animationDelay: `${delay.ask}ms` }}>
            <FreeAsk waiting={props.freeAsk.waiting} more={props.more} handles={false} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-1">
        <span className="font-display text-honey-text text-[13px] font-bold tracking-[0.12em] uppercase">
          Results
        </span>
        <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
          {props.firstName}, here’s what you missed in the last 30 days
        </h1>
        <p className="text-ink-2 text-[14px]">
          On {props.brandName ? `${props.brandName}’s` : "your"} {props.platform}.
        </p>
      </div>
      {strip}
      {props.dmAccessMissing && (
        <p className="text-ink-3 text-sm">
          Waggle couldn’t read your {props.platform} messages, only comments.
        </p>
      )}

      <div className="border-line bg-surface flex flex-col overflow-hidden rounded-2xl border">
        {locked && (
          <LockedBand n={props.locked} spam={props.lockedSpam} platform={props.platform} />
        )}

        {tiles.length > 0 && (
          <div
            className="part-in bg-success-soft flex flex-col gap-3 p-4 sm:p-5"
            style={{ animationDelay: `${delay.green}ms` }}
          >
            <p className="text-success text-[15px] font-semibold">{answerableLine(f)}</p>
            <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {tiles.map((t) => (
                <ResultTile
                  key={t.kind}
                  kind={t.kind}
                  platform={props.progress?.platform ?? null}
                  platformLabel={props.platform}
                  n={t.n}
                  text={t.text}
                  note={t.note}
                />
              ))}
            </ul>
          </div>
        )}

        {chips && (
          <div
            className="part-in border-line border-t p-4 sm:p-5"
            style={{ animationDelay: `${delay.chips}ms` }}
          >
            <Chips props={props} bare />
          </div>
        )}

        <AskRow
          firstReply={props.firstReply ?? false}
          into3={props.into3}
          footer={footer}
          className={cn("part-in", (tiles.length > 0 || chips) && "border-line border-t")}
          delay={delay.ask}
        />
      </div>
    </>
  );
}

/**
 * Free (board "The Free flow, screen by screen", approved 2 Dec): no price here. Answer them in the
 * chat with Waggle (/catch-up/reply), or skip and add another platform (the plans). Nothing
 * waiting: add another platform. No dashboard for Free.
 */
function FreeAsk({
  waiting,
  more,
  handles = true,
}: {
  waiting: number;
  more: MorePlace[];
  /** Waggle handles all of it above the buttons (off where it has its own column). */
  handles?: boolean;
}) {
  return (
    // Side by side whenever the column has room for both (Febron, 2 Dec), stacked when it
    // doesn't (a narrow laptop column); the badge centred under them.
    <div className="@container flex flex-col gap-3">
      {handles && <WaggleHandles />}
      <div className="flex flex-col gap-2 @[520px]:flex-row @[520px]:flex-nowrap [&>a]:whitespace-nowrap">
        <MarkMissedSeen waiting={waiting} visit="first" />
        {waiting > 0 ? (
          <>
            <Link href="/catch-up/reply?again=1" className={`${PRIMARY} no-underline`}>
              Answer {waiting === 1 ? "this one" : `these ${waiting}`} now
            </Link>
            <AddPlatformButton more={more} skip />
          </>
        ) : (
          <AddPlatformButton more={more} primary />
        )}
      </div>
      <TrustBadge />
    </div>
  );
}

/**
 * The Results footer, always shown: "Want to answer them now?" or, with nothing to answer, "Set up
 * how Waggle answers new messages?". Yes opens step 3's chat; Skip for now finishes setup with the safe
 * defaults and opens the Inbox, where Waggle's replies wait unsent.
 */
function AskRow({
  firstReply,
  into3,
  footer,
  className,
  delay,
}: {
  firstReply: boolean;
  into3: SetupScreen;
  footer: ReturnType<typeof resultsFooter>;
  className?: string;
  delay?: number;
}) {
  const copy = RESULTS_FOOTER_COPY[footer];
  return (
    <div
      className={cn("flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5", className)}
      style={delay === undefined ? undefined : { animationDelay: `${delay}ms` }}
    >
      <span className="flex min-w-[200px] flex-1 flex-col">
        <b className="font-semibold">{copy.title}</b>
        <span className="text-ink-2 text-sm">{copy.sub}</span>
      </span>
      <span className="flex flex-wrap gap-2">
        {firstReply ? (
          <Link href="/setup?screen=first" className={`${PRIMARY} no-underline`}>
            {copy.yes}
          </Link>
        ) : (
          <ScreenButton to={into3} className={PRIMARY}>
            {copy.yes}
          </ScreenButton>
        )}
        <form action={skipSetupAnswers} className="contents">
          <SkipButton />
        </form>
      </span>
    </div>
  );
}

/** What decides what the results show, from the page's numbers. */
const storyFactsOf = (props: Step2StoryProps, reading: boolean): StoryFacts => ({
  reading,
  read: !!props.progress,
  readBefore: !!props.readBefore,
  pastDms: props.pastDms,
  dmAccessMissing: props.dmAccessMissing,
  locked: props.locked,
  dmsOpen: props.pastDms ? props.closeToday : props.dmsOpen,
  commentsOpen: props.commentsOpen,
  reviewsOpen: props.reviewsOpen,
  replies: props.replies,
  needYou: props.needYou,
});

function LockedBand({ n, spam, platform }: { n: number; spam: number; platform: string }) {
  const rule = useRef<HTMLDialogElement>(null);
  const spamLine = lockedSpamLine(n, spam);
  return (
    <div className="part-in bg-danger-soft border-danger-border flex flex-wrap items-start gap-4 border-b p-4 sm:p-5">
      <span className="flex flex-col items-start gap-1.5">
        <b className="text-danger font-display text-[44px] leading-none font-bold tabular-nums">
          {n}
        </b>
        <span className="text-danger flex items-center gap-1 text-xs font-semibold tracking-wide uppercase">
          <Lock className="size-3.5" aria-hidden /> Locked
        </span>
      </span>
      <span className="flex min-w-[200px] flex-1 flex-col gap-1">
        <b className="text-danger text-[17px] leading-snug font-semibold">
          {n === 1
            ? "A DM you missed. You can’t answer it anymore."
            : "DMs you missed. You can’t answer them anymore."}
        </b>
        <span className="text-ink-2 text-sm leading-relaxed">
          {n === 1 ? "This customer" : "These customers"} on {platform} waited more than 24 hours,
          so {n === 1 ? "it’s" : "they’re"} locked by Meta.{" "}
          <button
            type="button"
            className="link-inline cursor-pointer"
            onClick={() => rule.current?.showModal()}
          >
            Meta’s 24-hour rule*
          </button>
        </span>
        {spamLine && <span className="text-ink-3 text-xs">{spamLine}</span>}
      </span>
      <MetaRule ref={rule} />
    </div>
  );
}

/** Meta's 24-hour rule, in place: Esc, Got it or a tap outside closes it. */
function MetaRule({ ref }: { ref: RefObject<HTMLDialogElement | null> }) {
  const close = () => ref.current?.close();
  return (
    <dialog
      ref={ref}
      aria-labelledby="meta-rule-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="bg-surface border-line text-ink m-auto w-[calc(100%-32px)] max-w-[440px] rounded-[18px] border p-0 shadow-[0_12px_32px_rgba(23,20,15,0.14)] backdrop:bg-[rgba(23,20,15,0.3)]"
    >
      <div className="flex flex-col gap-3 p-6">
        <h2 id="meta-rule-title" className="font-display text-[22px] leading-tight font-semibold">
          Meta’s 24-hour rule
        </h2>
        <p className="text-ink-2 text-[15px]">
          On Instagram and Facebook, a business can answer a DM only within 24 hours of the
          customer’s last message. After that, Meta locks the chat and your reply can’t be sent,
          unless the customer writes again.
        </p>
        <p className="text-ink-2 text-[15px]">
          That’s why these DMs are lost: they waited longer than a day. With Waggle, customers get
          an answer in minutes, so a DM doesn’t get locked again.
        </p>
        <div>
          <button type="button" className={PRIMARY} onClick={close} autoFocus>
            Got it
          </button>
        </div>
      </div>
    </dialog>
  );
}

const TILE_ICON: Record<TileKind, ReactNode> = {
  dms: <Clock aria-hidden />,
  comments: <MessageCircle aria-hidden />,
  reviews: <Star aria-hidden />,
};

function ResultTile({
  kind,
  platform,
  platformLabel,
  n,
  text,
  note,
}: {
  kind: TileKind;
  platform: string | null;
  platformLabel: string;
  n: number;
  text: string;
  note: string | null;
}) {
  return (
    <li className="border-success/25 bg-surface flex items-center gap-3 rounded-xl border p-3">
      <span className="relative shrink-0">
        {platform ? (
          <PlatformMark platform={platform} size={32} />
        ) : (
          <span className="bg-success-soft text-success inline-flex size-8 items-center justify-center rounded-lg [&_svg]:size-4">
            {TILE_ICON[kind]}
          </span>
        )}
        {platform && (
          <span className="bg-success-soft text-success ring-surface absolute -right-1.5 -bottom-1.5 inline-flex size-[18px] items-center justify-center rounded-full ring-2 [&_svg]:size-2.5">
            {TILE_ICON[kind]}
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-col">
        <b className="text-success text-[26px] leading-none font-semibold tabular-nums">{n}</b>
        <span className="text-ink-2 text-sm leading-snug">
          {text}
          <span className="sr-only"> on {platformLabel}</span>
        </span>
        {note && <span className="text-success text-xs font-medium">{note}</span>}
      </span>
    </li>
  );
}

const CHIP =
  "border-line-strong bg-surface text-ink hover:border-ink inline-flex min-h-10 items-center gap-2 rounded-full border py-1.5 pr-3 pl-1.5 text-sm font-semibold no-underline";

function ChipFace({ platform, label }: { platform: string; label: string }) {
  return (
    <>
      <PlatformMark platform={platform} size={26} />
      {label}
      <Plus className="text-ink-3 size-4" aria-hidden />
    </>
  );
}

/**
 * "Waggle only checked Instagram. Customers may be waiting here too:" one chip per place, each
 * connecting it here; with Free full, the Solo pop-up on this page. "+N more" opens step 1.
 */
function Chips({ props, bare = false }: { props: Step2StoryProps; bare?: boolean }) {
  if (props.more.length === 0) return null;
  const shown = props.more.slice(0, CHIPS_SHOWN);
  const rest = props.more.length - shown.length;
  return (
    <div className={cn("flex flex-col gap-2.5", !bare && "card px-3.5 py-3")}>
      <p className="text-ink-2 text-sm">
        <b className="text-ink font-semibold">Waggle only checked {props.platform}.</b> Customers
        may be waiting here too:
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {shown.map((m) =>
          m.upgradeHref ? (
            <Link
              key={m.platform}
              href={m.upgradeHref}
              scroll={false}
              className={CHIP}
              aria-label={`Connect ${m.label}`}
            >
              <ChipFace platform={m.platform} label={m.label} />
            </Link>
          ) : (
            <form key={m.platform} action={connectAccount} className="contents">
              <input type="hidden" name="platform" value={m.platform} />
              <input type="hidden" name="back" value="/setup" />
              <ConnectSubmit platform={m.label} className={CHIP}>
                <ChipFace platform={m.platform} label={m.label} />
              </ConnectSubmit>
            </form>
          ),
        )}
        {rest > 0 && (
          <Link
            href="/connect?all=1"
            className="text-ink-2 hover:text-ink inline-flex min-h-10 items-center px-1.5 text-sm font-semibold"
          >
            +{rest} more
          </Link>
        )}
      </div>
    </div>
  );
}

const SKIP =
  "border-line bg-surface hover:border-honey inline-flex min-h-11 items-center justify-center rounded-xl border px-4 text-sm font-semibold";

function SkipButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className="border-line bg-surface hover:border-honey inline-flex min-h-11 items-center justify-center rounded-xl border px-4 text-sm font-semibold"
    >
      {pending ? "Loading…" : "Skip for now"}
    </button>
  );
}
