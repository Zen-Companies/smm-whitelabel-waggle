"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { Clock, Lock, MessageCircle, Pause, Play, Plus, Star } from "lucide-react";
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
// Straight to the pure modules, not the catch-up barrel (it re-exports server-only code).
import { phaseProgress } from "@/features/catch-up/first-connect-copy";
import type { CatchUpProgress } from "@/features/catch-up/reveal-data";
import type { StripDay } from "./day-strip";
import { DayStripView } from "./day-strip-view";
import type { SetupScreen } from "./flow";
import { ConnectSubmit } from "./connect-pending";
import { ReadingPart, ReadingTiles, SmallStrip, useReading } from "./reading-part";
import { skipSetupAnswers } from "./actions";
import { MarkMissedSeen } from "./missed-seen";
import { ReadAgainCard } from "./read-again";
import type { ReadAgain } from "./reading";
import { BeeDivider } from "./bee-divider";
import { AddPlatformButton, MoreAccounts } from "./more-accounts";
import { TrustBadge } from "./trust-badge";
import { WaggleHandles } from "./waggle-handles";
import { messagesSoFar } from "./card-first";
import { Combs } from "./combs";
import { PRIMARY, ScreenButton, ScreenTitle } from "./setup-frame";
import {
  messagesOffShown,
  resultsGate,
  withAnswer,
  type ReadAnswers,
  type ReadQuestionKey,
} from "./quiet-path";
import { MessagesOffView, MessagesReadingView } from "./messages-off";
import { ReadQuestions, ReadyLine } from "./read-questions";
import { saveReadAnswerAction, settleReadAnswersAction } from "./read-answer-actions";
import { QuietView, type QuietScreen } from "./quiet-view";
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
   * Quiet accounts (board A, approved 4 Dec): Worker Bee's 3 questions while Waggle reads, with
   * what's saved so far. Null where there's no fresh read (read before, nothing to read).
   */
  questions?: { answers: ReadAnswers } | null;
  /**
   * Quiet accounts, step 1 (behind QUIET_PATH_ENABLED): "Your page is quiet" replaces the results
   * when the read found fewer than 5 messages. Null: today's results.
   */
  quiet?: QuietScreen | null;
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

  // Quiet accounts (board A, 4 Dec): the questions, saved as tapped, and when the results may show.
  // Only for a read that was still going when the page opened (its reading scene plays).
  const [asking] = useState(
    () =>
      !!props.questions &&
      !props.atResults &&
      storyScenes(storyFactsOf(props, reading)).includes("reading"),
  );
  const [answers, setAnswers] = useState<ReadAnswers>(props.questions?.answers ?? {});
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [clock, setClock] = useState(() => Date.now());
  const gate = asking
    ? resultsGate({
        readDone: !reading,
        startedAt: p?.startedAt ?? null,
        now: clock,
        answers,
        answering: saving,
      })
    : reading
      ? "reading"
      : "results";
  // The 45 s wait (owners who touch nothing) is counted while the read is done and the screen waits.
  const waiting = asking && !reading && gate === "ready";
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(id);
  }, [waiting]);

  // The reading scene stays while the gate holds, also once the read itself is done.
  const holdReading = reading || (asking && gate !== "results");
  const scenes = useMemo(() => storyScenes(storyFactsOf(props, holdReading)), [props, holdReading]);

  const onAnswer = useCallback(
    async (question: ReadQuestionKey, value: string | null) => {
      const before = answers;
      setFailed(false);
      setSaving(true);
      setAnswers(withAnswer(before, { question, value }, new Date()));
      const r = await saveReadAnswerAction({ question, value });
      if (r.ok) {
        setAnswers(r.answers);
      } else {
        setAnswers(before);
        setFailed(true);
      }
      setClock(Date.now());
      setSaving(false);
    },
    [answers],
  );

  // Reduced motion skips the reading scene, except while Worker Bee is asking.
  const shown: Scene =
    reduced && !(asking && gate !== "results") ? "results" : currentScene(scenes, state.at);
  const running = shown !== "results" && !state.paused;

  useEffect(() => {
    if (!running) return;
    const id = setInterval(
      () => dispatch({ type: "tick", ms: TICK_MS, scenes, holding: gate !== "results" }),
      TICK_MS,
    );
    return () => clearInterval(id);
  }, [running, scenes, gate]);

  // The results show: "want most" not answered is saved as Waggle's guess, once.
  const settled = useRef(false);
  const settle = !!props.questions && shown === "results" && !reading;
  useEffect(() => {
    if (!settle || settled.current) return;
    settled.current = true;
    void settleReadAnswersAction();
  }, [settle]);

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
      {shown === "reading" ? (
        // The reading stays one narrow column, also in Free's wide frame.
        <div className="mx-auto flex w-full max-w-[608px] flex-col gap-3.5">
          <div className="flex items-center gap-1.5">
            <span className="bg-line h-1 flex-1 overflow-hidden rounded-full" aria-hidden>
              <span
                className="bg-ink block h-full transition-[width] duration-100 ease-linear"
                style={{ width: `${reading && p ? phaseProgress(p.phase) : 100}%` }}
              />
            </span>
            <button
              type="button"
              className="text-ink-3 hover:text-ink inline-flex size-9 items-center justify-center"
              aria-label={state.paused ? "Play" : "Pause"}
              onClick={() => dispatch({ type: "toggle" })}
            >
              {state.paused ? (
                <Play className="size-3.5" aria-hidden />
              ) : (
                <Pause className="size-3.5" aria-hidden />
              )}
            </button>
            <button
              type="button"
              className="text-ink-3 hover:text-ink min-h-9 px-1 text-[13px] font-medium"
              onClick={() => dispatch({ type: "skip" })}
            >
              Skip
            </button>
          </div>
          <div className="part-in flex flex-col gap-3.5" aria-live="polite">
            <ScreenTitle
              title={reading ? "Reading your last 30 days…" : "Waggle read your last 30 days"}
              sub={reading ? "About two minutes." : undefined}
            />
            {asking && p ? (
              // Board "Reading screen: questions first" (approved 4 Dec): Worker Bee's card right
              // under the title, the numbers (live, kept after), then once the read is done the
              // ready line and the way on, and the 30-day strip last, smaller.
              <>
                <ReadQuestions
                  answers={answers}
                  saving={saving}
                  failed={failed}
                  onAnswer={(q, v) => void onAnswer(q, v)}
                />
                <ReadingTiles initial={p} />
                {gate === "ready" && <ReadyLine onSeeResults={() => dispatch({ type: "skip" })} />}
                {props.bubbles && reading && (
                  <ReadingHive bubbles={props.bubbles} found={p} still={reduced} />
                )}
                {reading ? (
                  <ReadingPart
                    initial={p}
                    handle={props.handle}
                    days={days}
                    now={props.now}
                    questionsFirst
                  />
                ) : (
                  <SmallStrip>
                    <DayStripView days={days} now={props.now} />
                  </SmallStrip>
                )}
              </>
            ) : (
              <>
                {props.bubbles && reading && p && (
                  <ReadingHive bubbles={props.bubbles} found={p} still={reduced} />
                )}
                {strip}
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="part-in flex flex-col gap-3.5">
          <Results props={props} strip={strip} reading={reading} />
        </div>
      )}
    </div>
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
  // Onboarding fix 4: Instagram kept the messages private: not "quiet" on comments alone.
  if (!props.readBefore && props.progress && messagesOffShown(props.progress)) {
    return <MessagesOffView />;
  }
  if (props.quiet && !props.readBefore && props.progress) {
    return (
      <QuietView
        screen={props.quiet}
        skip={
          props.freeAsk ? (
            <Link href="/connect-more" className={`${SKIP} no-underline`}>
              Skip
            </Link>
          ) : (
            <ScreenButton to={props.into3} className={SKIP}>
              Skip
            </ScreenButton>
          )
        }
      />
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

/**
 * Card-first (board "Card-first onboarding", 6 · approved 30 Nov): while Waggle reads, what
 * customers asked about (topics only, never names, handles or their words) drifts into the
 * honeycomb, each bubble about 1.8 s; with "N messages so far" from the reading's counters.
 * Reduced motion: the bubbles sit still beside the comb.
 */
function ReadingHive({
  bubbles,
  found,
  still,
}: {
  bubbles: string[];
  found: { messagesFound: number; commentsFound: number };
  still: boolean;
}) {
  const shown = bubbles.length > 0 ? bubbles : ["", "", ""];
  return (
    <div className="flex flex-col items-center gap-2" aria-hidden={false}>
      <div className="relative flex h-[92px] w-full max-w-[320px] items-center justify-center overflow-hidden">
        {shown.map((b, i) => (
          <span
            key={`${b}-${i}`}
            aria-hidden
            className={cn(
              "border-line bg-surface absolute rounded-full border px-2.5 py-1 text-[12.5px] whitespace-nowrap shadow-sm",
              !still && "hive-drift",
            )}
            style={
              {
                "--from-x": `${[-130, 0, 130][i % 3]}px`,
                "--from-y": `${[-20, -40, -20][i % 3]}px`,
                left: "50%",
                top: "50%",
                transform: still
                  ? `translate(calc(-50% + ${[-110, 0, 110][i % 3]}px), calc(-50% + ${[-24, -34, -24][i % 3]}px))`
                  : undefined,
                animationDelay: `${i * 0.6}s`,
              } as React.CSSProperties
            }
          >
            💬{b ? ` ${b}` : ""}
          </span>
        ))}
        <span className="relative z-[1] mt-8">
          <Combs on={1} of={3} size={20} />
        </span>
      </div>
      <span className="text-ink-2 text-[13.5px] font-semibold tabular-nums" aria-live="polite">
        {messagesSoFar(found)}
      </span>
    </div>
  );
}
