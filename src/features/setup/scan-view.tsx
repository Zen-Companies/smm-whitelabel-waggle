"use client";

import Link from "next/link";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronRight, Heart, MessageCircle } from "lucide-react";
import { cn } from "cn";
import { BeeLoading } from "@/components/app/bee";
import { PlatformMark } from "@/components/app/platform-mark";
// Straight to the pure modules, not the catch-up barrel (it re-exports server-only code).
import { phaseProgress } from "@/features/catch-up/first-connect-copy";
import { POLL_MS } from "@/features/catch-up/progress-schema";
import type { CatchUpProgress } from "@/features/catch-up/reveal-data";
import type { KnowFasterView } from "@/features/knowledge-base/know-faster-data";
import { KnowFasterPart } from "./know-faster";
import { OnboardingSteps } from "./onboarding-steps";
import { ReadingTiles, useReading } from "./reading-part";
import { STARTING_READ_MS } from "./reading";
import { PRIMARY, QUIET } from "./setup-frame";
import {
  choiceCopy,
  nothingCopy,
  SCAN_LINE_MS,
  scanLine,
  type ChoiceLine,
  type StartPath,
} from "./start-path";
import { pickStartPathAction } from "./start-path-actions";
import { ExitLink } from "./exit-link";
import { DayPostCard, type DayPost } from "./day/post-card";

// Combined onboarding, part 1 (approved 5 Dec): Walter's Scan. While Waggle reads, the waggle-dance
// loader "Reading your last 30 days on <Platform>" with his rotating lines and our number tiles
// counting up; the bar follows the real read (never a fixed 4 s). Once the read is done, "Here's
// what Waggle found" with the two choices, SUGGESTED from the data. 5a "Nothing to catch up on"
// when DMs were picked with little waiting. No Worker Bee questions here any more.

/** The top of every scan screen: the step bar (step 2) and "<mark> Facebook connected". */
export function ScanTop({
  platformId,
  platform,
  third,
}: {
  platformId: string;
  platform: string;
  third?: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <OnboardingSteps current={2} third={third} />
      <span className="text-ink-2 inline-flex items-center gap-1.5 text-[13px] font-medium">
        <PlatformMark platform={platformId} size={18} />
        {platform} connected
      </span>
    </div>
  );
}

/** When the reading screen first showed in this tab (S11 or S13), for the rotating line. */
let scanStartedAt: number | null = null;

/** Which rotating line shows now: 0 on the server and the first mount, then by the clock. */
function scanLineNow(): number {
  if (typeof window === "undefined") return 0;
  scanStartedAt ??= Date.now();
  return Math.floor((Date.now() - scanStartedAt) / SCAN_LINE_MS);
}

/** The loader while Waggle reads, its numbers live from the ReadingProvider around step 2. */
export function ScanLoader({
  initial,
  platform,
  handle,
  know,
  ready = false,
  onQuestion,
  starting = false,
}: {
  initial: CatchUpProgress;
  platform: string;
  handle: string;
  /** Know the business faster (10 Dec): Google, the website and what's found so far. */
  know?: KnowFasterView | null;
  /**
   * Onboarding PA (11 Dec): the read is done while a question is open; the screen stays and says
   * "Your results are ready" until it's answered or put off.
   */
  ready?: boolean;
  /** Whether a question is open (the results gate). */
  onQuestion?: (open: boolean) => void;
  /** Connected, the read not started yet (S11): the same screen, the bar at 0%. */
  starting?: boolean;
}) {
  const reading = useReading();
  const p = reading?.progress ?? initial;
  const health = reading?.health ?? "ok";
  // Onboarding P4: the rotating line goes on where it was when S11 becomes S13 (no jump back to
  // the first line); the first mount starts the clock, so the server's render matches.
  const [line, setLine] = useState(scanLineNow);
  useEffect(() => {
    const id = setInterval(() => setLine(scanLineNow()), SCAN_LINE_MS);
    return () => clearInterval(id);
  }, []);
  const pct = starting ? 0 : p.phase === "ready" ? 100 : phaseProgress(p.phase);
  return (
    <div className="flex flex-col gap-5">
      {ready ? (
        <div className="flex flex-col items-center gap-2 pt-4 text-center" aria-live="polite">
          <Check className="text-success size-7" strokeWidth={2.4} aria-hidden />
          <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
            Your results are ready
          </h1>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 pt-4 text-center" aria-live="polite">
          <BeeLoading />
          <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
            Reading your last 30 days on {platform}
          </h1>
          <p key={line} className="part-in text-ink-2 text-[14px]">
            {scanLine(line)}
          </p>
          <span
            className="bg-line block h-1.5 w-[180px] overflow-hidden rounded-full"
            role="progressbar"
            aria-label="How far the read is"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span
              className="bg-honey block h-full transition-[width] duration-500 ease-out"
              style={{ width: `${pct}%` }}
            />
          </span>
          {/* Onboarding P4 (owner, 11 Dec): no time promise and no invitation to leave; the
              rotating line and the bar say it's moving. */}
          {health !== "ok" && (
            <div
              role="status"
              className="border-line bg-surface flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-xl border px-3 py-2.5 text-[13px]"
            >
              <span>
                <b className="font-semibold">
                  {health === "offline"
                    ? "Waggle can’t check how the reading is going"
                    : "This is taking longer than usual"}
                </b>{" "}
                <span className="text-ink-2">
                  {health === "offline"
                    ? "Your connection may have dropped. Nothing is lost."
                    : "Waggle keeps reading in the background. You can keep going."}
                </span>
              </span>
              <button type="button" className={QUIET} onClick={() => reading?.checkAgain()}>
                Check again
              </button>
            </div>
          )}
        </div>
      )}
      <ReadingTiles initial={p} />
      <KnowFasterPart view={know} ready={ready} onOpen={onQuestion} />
      <p className="text-ink-3 text-center text-[12.5px]">
        {handle} is connected. Not the right account?{" "}
        <Link href="/settings/accounts" className="link-inline">
          Switch
        </Link>
      </p>
    </div>
  );
}

/**
 * Onboarding P4 (owner, 11 Dec): the moment between the account's connect and its read starting
 * (S11) is the reading screen itself (S13), the bar at 0% and the tiles at 0, so nothing visibly
 * swaps when the read starts. It fetches the page again every 2 s until the read shows up, and
 * stops after a couple of minutes (the server then stops calling it "starting").
 */
export function StartingScan({
  platformId,
  platform,
  handle,
}: {
  platformId: string;
  platform: string;
  handle: string;
}) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), POLL_MS);
    const stop = setTimeout(() => clearInterval(id), STARTING_READ_MS);
    return () => {
      clearInterval(id);
      clearTimeout(stop);
    };
  }, [router]);
  const zero: CatchUpProgress = {
    catchUpId: "",
    phase: "reading",
    platform: platformId,
    handle: null,
    commentsFound: 0,
    messagesFound: 0,
    waiting: 0,
    capped: false,
    dmAccessMissing: false,
  };
  return (
    <div className="flex flex-1 flex-col gap-3.5">
      <div className="mx-auto flex w-full max-w-[608px] flex-col gap-4">
        <ScanTop platformId={platformId} platform={platform} />
        <ScanLoader initial={zero} platform={platform} handle={handle} starting />
      </div>
    </div>
  );
}

const STAT_TONE: Record<ChoiceLine["tone"], string> = {
  plain: "text-ink",
  // HIG pass (7 Dec): red is for errors and destructive actions, not a number.
  danger: "text-ink",
  honey: "text-honey-text",
  success: "text-success",
};

function ChoiceButton({
  path,
  line,
  suggested,
  disabled,
  onPick,
}: {
  path: StartPath;
  /** No stat when nothing was read (read before elsewhere): the body only. */
  line: ChoiceLine | { stat: null; tone: ChoiceLine["tone"]; body: string };
  suggested: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  const Icon = path === "dms" ? MessageCircle : Heart;
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={disabled}
      className={cn(
        "relative flex w-full items-start gap-3 rounded-2xl border p-4 text-left transition-colors duration-150 disabled:opacity-70",
        suggested
          ? "border-honey bg-honey text-[#17140F]"
          : "border-line bg-surface hover:border-honey",
      )}
    >
      {suggested && (
        <span className="absolute -top-2.5 right-4 rounded-full bg-[#17140F] px-2.5 py-0.5 text-[12px] font-bold tracking-[0.06em] text-[#F3EFE6]">
          SUGGESTED
        </span>
      )}
      <Icon className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <b className="text-[16px] font-semibold">
          {path === "dms" ? "Get on top of my DMs" : "Get more engagement"}
        </b>
        {line.stat && (
          <b className={cn("text-[14px] font-semibold", suggested ? "" : STAT_TONE[line.tone])}>
            {line.stat}
          </b>
        )}
        <span className={cn("text-[13.5px]", suggested ? "text-[#17140F]/80" : "text-ink-2")}>
          {line.body}
        </span>
      </span>
      {/* HIG: a tappable row shows a chevron. */}
      <ChevronRight
        className={cn(
          "size-5 shrink-0 self-center",
          suggested ? "text-[#17140F]/70" : "text-ink-3",
        )}
        strokeWidth={2}
        aria-hidden
      />
    </button>
  );
}

/**
 * "Here's what Waggle found": the read's numbers and the two choices. A pick is saved on the
 * business, then the page opens that path (router refresh by the action's revalidate).
 */
export function ChoiceCard({
  progress,
  platform,
  brandName,
  dayPost,
  onPicked,
}: {
  progress: CatchUpProgress;
  platform: string;
  brandName: string | null;
  /** The post approved in Your day with Waggle, on top (17 Dec). */
  dayPost?: DayPost | null;
  onPicked: (path: StartPath) => void;
}) {
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const copy = choiceCopy({
    platform,
    waiting: progress.waiting,
    messages: progress.commentsFound + progress.messagesFound,
    postsFound: progress.postsFound ?? null,
    commentsOnly: !!progress.commentsOnly,
  });
  const suggested = copy.order[0];
  const pick = (path: StartPath) =>
    start(async () => {
      setFailed(false);
      const r = await pickStartPathAction({ path, from: "choice", suggested }).catch(() => ({
        ok: false,
      }));
      if (!r.ok) {
        setFailed(true);
        return;
      }
      onPicked(path);
    });
  return (
    <div className="flex flex-col gap-4">
      <DayPostCard post={dayPost} />
      <p className="text-success inline-flex items-center gap-1.5 text-[13px] font-semibold">
        <Check className="size-4" strokeWidth={2.4} aria-hidden />
        Read done{brandName ? ` · ${brandName}` : ""}
      </p>
      {/* HIG pass (7 Dec): on a phone the numbers are one short row and the choices sit on the
          page (no card around the cards), so both choices are on the first screen. */}
      <ReadingTiles initial={progress} suggested={suggested} compact />
      <section
        aria-labelledby="found-title"
        className="sm:border-line sm:bg-surface flex flex-col gap-4 sm:rounded-[18px] sm:border sm:p-4 sm:shadow-[0_12px_32px_rgba(60,40,0,0.08)] md:p-5"
      >
        <div className="flex flex-col gap-1">
          <h1
            id="found-title"
            className="font-display text-[22px] leading-tight font-semibold md:text-[24px]"
          >
            Here&apos;s what Waggle found
          </h1>
          <p className="text-ink-2 text-[14px]">{copy.sub}</p>
        </div>
        <div className="flex flex-col gap-4 pt-1">
          {copy.order.map((path, i) => (
            <ChoiceButton
              key={path}
              path={path}
              line={path === "dms" ? copy.dms : copy.engagement}
              suggested={i === 0}
              disabled={pending}
              onPick={() => pick(path)}
            />
          ))}
        </div>
        {failed && (
          <p role="alert" className="text-danger text-sm">
            Couldn&apos;t save your pick. Try again.
          </p>
        )}
      </section>
    </div>
  );
}

function Tick({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-[13.5px]">
      <Check className="text-success mt-0.5 size-4 shrink-0" strokeWidth={2.4} aria-hidden />
      <span className="text-ink-2">{children}</span>
    </li>
  );
}

/**
 * 5a "Nothing to catch up on" (Walter's DMQuiet): DMs picked with fewer than 5 waiting. Good news
 * with the real numbers, why it's quiet, Waggle watching from now on, then Get more messages
 * (the engagement path) or Go to my home.
 */
export function NothingToCatchUp({
  progress,
  platform,
  homeHref,
  dayPost,
}: {
  /** Null: the account was read before (owner, 10 Dec): no numbers, nothing new was read. */
  progress: CatchUpProgress | null;
  platform: string;
  homeHref: string;
  /** The post approved in Your day with Waggle, on top (17 Dec). */
  dayPost?: DayPost | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const copy = progress
    ? nothingCopy({
        messages: progress.commentsFound + progress.messagesFound,
        waiting: progress.waiting,
        postsFound: progress.postsFound ?? null,
      })
    : null;
  const toEngagement = () =>
    start(async () => {
      setFailed(false);
      const r = await pickStartPathAction({
        path: "engagement",
        from: "nothing",
        suggested: null,
      }).catch(() => ({ ok: false }));
      if (!r.ok) setFailed(true);
      // Read before: engagement is the first post, as on the read-before choice.
      else if (!progress) router.push("/setup/first-post");
    });
  return (
    <div className="flex flex-1 flex-col gap-4">
      <DayPostCard post={dayPost} />
      <div className="flex flex-col gap-1.5">
        <h1 className="font-display text-[24px] leading-tight font-semibold md:text-[28px]">
          Nothing to catch up on
        </h1>
        {progress ? (
          <p className="text-ink-2 inline-flex items-center gap-1.5 text-[13.5px]">
            <PlatformMark platform={progress.platform} size={18} />
            Last 30 days on {platform}
          </p>
        ) : (
          // Read before: the read-before choice's own line (no numbers to show).
          <p className="text-ink-2 text-[13.5px]">Waggle will catch every new DM from here on.</p>
        )}
      </div>
      {copy && (
        <div
          className={cn(
            "flex flex-col gap-1 rounded-2xl border p-4",
            copy.tone === "success"
              ? "border-success/25 bg-success-soft"
              : "border-line bg-surface",
          )}
        >
          <p className="flex items-baseline gap-2">
            <b
              className={cn(
                "font-display text-[40px] leading-none font-semibold",
                copy.tone === "success" ? "text-success" : "text-ink",
              )}
            >
              {copy.big}
            </b>
            <b className="text-[15px] font-semibold">{copy.stat}</b>
          </p>
          {copy.note && <p className="text-ink-2 text-[13.5px]">{copy.note}</p>}
        </div>
      )}
      {copy && (
        <div className="border-line bg-surface flex flex-col gap-1.5 rounded-2xl border p-4">
          <h2 className="text-[15px] font-semibold">Why it&apos;s this quiet</h2>
          <p className="text-ink-2 text-[13.5px]">{copy.why}</p>
          <button
            type="button"
            onClick={toEngagement}
            disabled={pending}
            className="action-link self-start text-[13.5px]"
          >
            See what Waggle found →
          </button>
        </div>
      )}
      <div className="border-line bg-surface flex flex-col gap-2 rounded-2xl border p-4">
        <h2 className="text-[15px] font-semibold">Waggle is watching from now on</h2>
        <p className="text-ink-2 text-[13.5px]">
          When messages start coming in, you&apos;re ready.
        </p>
        <ul className="flex flex-col gap-1.5">
          <Tick>
            <b className="text-ink font-semibold">One inbox.</b> Every new DM and comment lands in
            one place.
          </Tick>
          <Tick>
            <b className="text-ink font-semibold">A reply ready.</b> Waggle writes it before you
            open it. You tap send.
          </Tick>
          <Tick>
            <b className="text-ink font-semibold">A text when it matters.</b> We text you when a hot
            lead comes in.
          </Tick>
        </ul>
      </div>
      {failed && (
        <p role="alert" className="text-danger text-sm">
          Couldn&apos;t save. Try again.
        </p>
      )}
      <div className="border-line bg-page sticky bottom-0 z-10 -mx-4 mt-auto flex flex-col items-stretch gap-1 border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        <button type="button" onClick={toEngagement} disabled={pending} className={PRIMARY}>
          {pending ? "Opening…" : "Get more messages"}
        </button>
        <ExitLink how="go_home" to={homeHref} className={cn(QUIET, "justify-center")}>
          Go to my home
        </ExitLink>
      </div>
    </div>
  );
}

/**
 * Walter's choice when the account was read before elsewhere (owner, 7 Dec): nothing new was
 * read, so no numbers and nothing SUGGESTED. DMs opens 5a in its read-before form and stays in
 * onboarding (owner, 10 Dec), engagement the first post; the pick is saved like the scan's.
 */
export function NoReadChoice({ onDms, top }: { onDms: () => void; top?: ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const pick = (path: StartPath) =>
    start(async () => {
      setFailed(false);
      const r = await pickStartPathAction({ path, from: "read_before", suggested: null }).catch(
        () => ({ ok: false }),
      );
      if (!r.ok) {
        setFailed(true);
        return;
      }
      // DMs stays in onboarding on 5a (owner, 10 Dec); engagement is the first post.
      if (path === "dms") onDms();
      else router.push("/setup/first-post");
    });
  const lines: Record<StartPath, { stat: null; tone: "plain"; body: string }> = {
    dms: { stat: null, tone: "plain", body: "Waggle will catch every new DM from here on." },
    engagement: {
      stat: null,
      tone: "plain",
      body: "Write one post and Waggle shares it to all your socials at once. More likes, more comments, more people finding you.",
    },
  };
  return (
    <section aria-labelledby="no-read-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1
          id="no-read-title"
          className="font-display text-[22px] leading-tight font-semibold md:text-[24px]"
        >
          What do you want to fix first?
        </h1>
        {top}
      </div>
      <div className="flex flex-col gap-4 pt-1">
        {(["dms", "engagement"] as const).map((path) => (
          <ChoiceButton
            key={path}
            path={path}
            line={lines[path]}
            suggested={false}
            disabled={pending}
            onPick={() => pick(path)}
          />
        ))}
      </div>
      {failed && (
        <p role="alert" className="text-danger text-sm">
          Couldn&apos;t save your pick. Try again.
        </p>
      )}
    </section>
  );
}
