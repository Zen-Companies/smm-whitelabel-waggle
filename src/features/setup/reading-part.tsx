"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { z } from "zod";
// Straight to the pure modules, not the catch-up barrel: it re-exports server-only code, which a
// client component can't import (Turbopack).
import { phaseLine, phaseProgress } from "@/features/catch-up/first-connect-copy";
import { parseProgress, POLL_MS } from "@/features/catch-up/progress-schema";
import type { CatchUpProgress } from "@/features/catch-up";
import { STRIP_DAYS, type StripDay } from "./day-strip";
import { DayStripView } from "./day-strip-view";
import { readingHealth, readingTiles, statAccent, type ReadingHealth } from "./reading";
import { QUIET, StatRow } from "./setup-frame";
import type { ListingHold } from "@/features/knowledge-base/listing-hold";

const PROGRESS_URL = "/api/catch-up/progress";
const STRIP_URL = "/api/setup/strip";
/** While reading, the page's parts 2 and 3 are fetched again this often (they fill in live). */
const REFRESH_MS = 10_000;
const count = z.number().int().min(0);
/** Onboarding P1: where the Google listing and website stand, sent with the poll. */
const knowStampSchema = z.object({ knowStamp: z.string().max(200).nullable() });
/** The reading screen waits for the Google search (11 Dec): the server's hold, with the poll. */
const holdSchema = z.object({ hold: z.enum(["pending", "asking", "go"]) });
const stripSchema = z.object({
  days: z.array(z.object({ dms: count, comments: count, noReply: count })).length(STRIP_DAYS),
});

export interface Reading {
  progress: CatchUpProgress | null;
  days: StripDay[];
  health: ReadingHealth;
  checkAgain: () => void;
}

const ReadingContext = createContext<Reading | null>(null);

/** The live reading from the ReadingProvider around step 2, or null outside it. */
export const useReading = (): Reading | null => useContext(ReadingContext);

/**
 * Step 2's reading, for the whole page (board "Setup, start to finish", approved 23 Nov): it sits
 * around the parts, so the reading keeps going while the owner opens "What they wanted" and
 * "Waggle's replies". It asks for the counters every 2 s, fetches the page again every 10 s (and
 * when the phase moves) so the other parts fill in, and once more when it's done. If nothing moves
 * for a long time or the asks keep failing, it stops and says so, with Check again.
 */
export function ReadingProvider({
  initial,
  days: initialDays,
  hold = "go",
  children,
}: {
  initial: CatchUpProgress | null;
  days: StripDay[];
  /**
   * The server's hold for the Google search when the page was rendered (listing-hold.ts). The
   * screen follows the page's own; the poll asks for the page again when the server's moves.
   */
  hold?: ListingHold;
  children: ReactNode;
}) {
  const router = useRouter();
  const [progress, setProgress] = useState(initial);
  const [days, setDays] = useState(initialDays);
  const [health, setHealth] = useState<ReadingHealth>("ok");
  const [round, setRound] = useState(0);
  // The poll's latest hold; the page's (rendered) one is `hold`.
  const [liveHold, setLiveHold] = useState(hold);
  const renderedHold = useRef(hold);
  useEffect(() => {
    renderedHold.current = hold;
  }, [hold]);
  const catchUpId = initial?.catchUpId ?? null;
  const phase = progress?.phase ?? null;
  // Once the read is done, the poll goes on only while the screen waits for the Google search
  // (at most LISTING_WAIT_MS, on the server's clock).
  const waiting = liveHold === "pending" || hold === "pending";
  const polling = catchUpId !== null && (phase !== "ready" || waiting) && health === "ok";

  useEffect(() => {
    if (!polling) return;
    let failures = 0;
    let lastChangeAt = Date.now();
    let lastSeen = "";
    let lastRefresh = Date.now();
    let lastStamp: string | null | undefined;
    const id = setInterval(async () => {
      try {
        const res = await fetch(PROGRESS_URL, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const body: unknown = await res.json();
        const next = parseProgress(body);
        failures = 0;
        // Onboarding P1 (11 Dec): the Google or website step moved ("Is this you?" or the website
        // question is ready, or answered): the page fetches its questions again at once.
        const stamp = knowStampSchema.safeParse(body);
        let refreshed = false;
        if (stamp.success) {
          const changed = lastStamp !== undefined && stamp.data.knowStamp !== lastStamp;
          lastStamp = stamp.data.knowStamp;
          if (changed) {
            refreshed = true;
            lastRefresh = Date.now();
            router.refresh();
          }
        }
        // The server's hold moved from the page's (the search ended, or the 20 s ran out): the
        // page is fetched again, so "Is this you?" or the results come with it.
        const held = holdSchema.safeParse(body);
        if (held.success) {
          setLiveHold(held.data.hold);
          if (held.data.hold !== renderedHold.current && !refreshed) {
            lastRefresh = Date.now();
            router.refresh();
          }
        }
        if (next && next.catchUpId === catchUpId) {
          const seen = JSON.stringify(next);
          if (seen !== lastSeen) {
            lastSeen = seen;
            lastChangeAt = Date.now();
          }
          setProgress(next);
        }
        const strip = await fetch(STRIP_URL, { cache: "no-store" });
        if (strip.status === 200) {
          const parsed = stripSchema.safeParse(await strip.json());
          if (parsed.success) setDays(parsed.data.days);
        }
        if (Date.now() - lastRefresh >= REFRESH_MS) {
          lastRefresh = Date.now();
          router.refresh();
        }
      } catch {
        failures += 1;
      }
      const h = readingHealth({ failures, lastChangeAt, now: Date.now() });
      if (h !== "ok") setHealth(h);
    }, POLL_MS);
    return () => clearInterval(id);
  }, [polling, catchUpId, router, round]);

  // A new phase (sorted, written, done): the other parts are fetched again at once.
  const lastPhase = useRef(phase);
  useEffect(() => {
    if (phase === lastPhase.current) return;
    lastPhase.current = phase;
    router.refresh();
  }, [phase, router]);

  const checkAgain = useCallback(() => {
    setHealth("ok");
    setRound((r) => r + 1);
    router.refresh();
  }, [router]);

  return (
    <ReadingContext.Provider value={{ progress, days, health, checkAgain }}>
      {children}
    </ReadingContext.Provider>
  );
}

/**
 * Step 2's reading scene while Waggle reads: the 30-day strip with the bee and the counters, all
 * plain, counting up in place. The numbers come from the ReadingProvider around the page.
 */
export function ReadingPart({
  initial,
  handle,
  days: initialDays,
  now,
  questionsFirst = false,
}: {
  initial: CatchUpProgress;
  handle: string;
  days: StripDay[];
  /** ISO time the page was rendered (the strip's dates). */
  now: string;
  /**
   * Board "Reading screen: questions first" (4 Dec): the number tiles show above (ReadingTiles),
   * so this part is the strip only, smaller, with its line under it.
   */
  questionsFirst?: boolean;
}) {
  const reading = useContext(ReadingContext);
  const p = reading?.progress ?? initial;
  const days = reading?.days ?? initialDays;
  const health = reading?.health ?? "ok";
  const tiles = readingTiles(p);
  const strip = (
    <DayStripView
      days={days}
      now={now}
      progress={health === "ok" && p.phase !== "ready" ? phaseProgress(p.phase) : undefined}
    />
  );
  const connected = (
    <p className={questionsFirst ? "text-ink-3 text-[12.5px]" : "text-ink-2 text-[13.5px]"}>
      {handle} is connected. Not the right account?{" "}
      <Link href="/settings/accounts" className="link-inline">
        Switch
      </Link>
    </p>
  );
  return (
    <div className="flex flex-col gap-3">
      {!questionsFirst && connected}
      {questionsFirst ? <SmallStrip>{strip}</SmallStrip> : strip}
      {!questionsFirst && (
        <StatRow stats={tiles} accent={statAccent(tiles)} label="What Waggle found" />
      )}
      {health === "ok" ? (
        <span className="text-ink-3 text-[12.5px]">{phaseLine(p.phase, p.platform)}</span>
      ) : (
        <div
          role="status"
          className="border-line bg-surface flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2.5 text-[13px]"
        >
          <span className="min-w-[200px] flex-1">
            <b className="font-semibold">
              {health === "offline"
                ? "Waggle can’t check how the reading is going"
                : "This is taking longer than usual"}
            </b>
            <br />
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
      {questionsFirst && connected}
    </div>
  );
}

/** The 30-day strip, smaller, last on the reading screen (board "questions first", 4 Dec). */
export function SmallStrip({ children }: { children: ReactNode }) {
  return <div className="w-full max-w-[340px] opacity-90">{children}</div>;
}

/**
 * The number tiles (posts you made, comments, messages, waiting): live while Waggle reads, kept
 * once it's done. 2 per row on a phone, 4 on a computer.
 */
export function ReadingTiles({
  initial,
  suggested,
  compact,
}: {
  initial: CatchUpProgress;
  /** Once read: the honey follows the suggested path. */
  suggested?: "dms" | "engagement";
  compact?: boolean;
}) {
  const reading = useContext(ReadingContext);
  const tiles = readingTiles(reading?.progress ?? initial);
  return (
    <StatRow
      stats={tiles}
      accent={statAccent(tiles, suggested)}
      label="What Waggle found"
      compact={compact}
    />
  );
}
