"use client";

import { cn } from "cn";
import { PRIMARY, QUIET } from "../setup-frame";
import {
  dayTitle,
  EXTRA_WORDS,
  isWriting,
  onItsOwnLine,
  shownLines,
  WORDS,
  type LineView,
} from "./day";
import { CHECK_WITH_OWNER, type ChatTurn } from "../try-first";
import { DayDesk } from "./day-desk";
import { OK, Post, QUIET_LINE, Tell, When } from "./day-pieces";
import { Bubble, Hexagon, Note, Preview, Title, useMedia, WritingBars } from "./parts";
import type { Scene } from "./place";

// Screen 4, "Your {weekday} with Waggle", and 6, Tell Waggle: finished work in the order of the
// day, each line as soon as it's ready (4a), only as long as what's known allows (4b). It opens on
// "Ask me first", which is what Free does; "Reply on its own" shows the same day answered, with the
// plan said plainly and nothing to buy (4c). Send changes only this preview. A phone scrolls through
// it in one column; a computer has the whole day on one screen (day-desk.tsx).

export type DayMode = "ask" | "own";

function Line({
  line,
  mode,
  hasPhoto,
  busy,
  onOpen,
  onSend,
  onTell,
  onSave,
}: {
  line: LineView;
  mode: DayMode;
  hasPhoto: boolean;
  busy: boolean;
  onOpen: () => void;
  onSend: () => void;
  onTell: (answer: string) => void;
  onSave: (change: { text?: string; approve?: boolean }) => void;
}) {
  const heading = <When line={line} hasPhoto={hasPhoto} />;
  const night = line.slot === "night";
  const talk = (
    <>
      <Bubble from="customer">{line.question}</Bubble>
      {line.reply && <Bubble from="waggle">{line.reply}</Bubble>}
      {/* "When Waggle doesn't know the answer" (board, 17 Dec): on its own, the customer hears back. */}
      {!line.reply && line.needsOwner && mode === "own" && (
        <Bubble from="waggle">{CHECK_WITH_OWNER}</Bubble>
      )}
    </>
  );
  // A message Waggle answered opens as a conversation (5).
  const opens = line.channel === "message" && !line.needsOwner && !!line.reply;
  return (
    <li className="relative flex flex-col gap-2 pb-6 pl-7 last:pb-0">
      <span aria-hidden className="bg-honey-border absolute top-2 bottom-0 left-[5.5px] w-0.5" />
      <Hexagon
        className={cn(
          "absolute top-[3px] left-0",
          line.needsOwner ? "bg-danger" : night ? "bg-ink" : "bg-honey",
        )}
      />
      {line.channel === "post" ? (
        <>
          {heading}
          <Post line={line} busy={busy} onSave={onSave} />
        </>
      ) : opens ? (
        <button
          type="button"
          onClick={onOpen}
          className="-mx-1.5 flex cursor-pointer flex-col gap-2 rounded-xl px-1.5 text-left"
        >
          {heading}
          {talk}
        </button>
      ) : (
        <>
          {heading}
          {talk}
        </>
      )}

      {line.channel !== "post" && isWriting(line) && <WritingBars />}
      {line.channel !== "post" && !isWriting(line) && (
        <>
          {line.needsOwner ? (
            line.reply ? (
              <p className={OK}>{WORDS.knows}</p>
            ) : (
              <>
                <p className="text-danger text-[13px] font-semibold">{WORDS.wontGuess}</p>
                <Tell question={line.question} busy={busy} onTell={onTell} />
              </>
            )
          ) : (
            <>
              {line.channel === "comment" && <p className={QUIET_LINE}>{WORDS.privateToo}</p>}
              {mode === "own" ? (
                <p className={OK}>{night ? WORDS.answeredNight : WORDS.answered}</p>
              ) : night ? (
                <p className={QUIET_LINE}>{WORDS.readyNight}</p>
              ) : line.sent ? (
                <p className={OK}>{WORDS.sent}</p>
              ) : (
                <button type="button" className={`${PRIMARY} self-start`} onClick={onSend}>
                  {WORDS.send}
                </button>
              )}
            </>
          )}
        </>
      )}
    </li>
  );
}

/** PREVIEW, the title, and Ask me first or Reply on its own with its plan line. */
function DayHead({
  weekday,
  mode,
  onMode,
}: {
  weekday: number;
  mode: DayMode;
  onMode: (mode: DayMode) => void;
}) {
  return (
    <>
      <Preview />
      <div className="flex flex-col gap-1.5">
        <Title>{dayTitle(weekday)}</Title>
        <p className="text-ink-2 text-[15px] lg:text-[13px]">{WORDS.made}</p>
      </div>
      <div
        className="segmented !grid w-full shrink-0 grid-cols-2"
        role="group"
        aria-label={dayTitle(weekday)}
      >
        {(
          [
            ["ask", WORDS.askFirst],
            ["own", WORDS.onItsOwn],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            data-active={mode === m ? "" : undefined}
            onClick={() => onMode(m)}
            className="cursor-pointer justify-center"
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "own" && (
        <p role="status" className="text-ink-2 text-sm">
          {WORDS.plan}
        </p>
      )}
    </>
  );
}

export function DayPart({
  day,
  mode,
  onMode,
  timeUp,
  busy,
  error,
  scene,
  threads,
  onThread,
  onOpen,
  onSend,
  onTell,
  onSavePost,
  onReal,
  onBack,
}: {
  day: { weekday: number; lines: LineView[] };
  mode: DayMode;
  onMode: (mode: DayMode) => void;
  /** 45 seconds have passed: what's ready is the day. */
  timeUp: boolean;
  /** The line being saved. */
  busy: string | null;
  error: string | null;
  /** Their own place, as on the first screen (a computer). */
  scene: Scene | null;
  /** The conversations so far, by line. */
  threads: Readonly<Record<string, ChatTurn[]>>;
  onThread: (id: string, thread: ChatTurn[]) => void;
  onOpen: (id: string) => void;
  onSend: (id: string) => void;
  onTell: (id: string, answer: string) => void;
  onSavePost: (id: string, change: { text?: string; approve?: boolean }) => void;
  onReal: () => void;
  onBack: () => void;
}) {
  const all = shownLines(day.lines);
  const ready = timeUp ? all.filter((l) => !isWriting(l)) : all;
  const lines = mode === "own" ? ready.map(onItsOwnLine) : ready;
  const writing = !timeUp && all.some(isWriting);
  const hasPhoto = lines.some((l) => l.channel === "post" && l.photo);
  const told = lines.filter((l) => l.told).at(-1)?.told ?? null;
  const toldCard = told && (
    <div className="border-ink bg-surface flex flex-col gap-0.5 rounded-[14px] border-2 p-3.5">
      <span className="text-ink-3 text-[13px]">{WORDS.told}</span>
      <p className="text-ink text-[15px] break-words">{told}</p>
    </div>
  );
  const head = <DayHead weekday={day.weekday} mode={mode} onMode={onMode} />;
  const wide = useMedia("(min-width: 1024px)");
  if (wide) {
    return (
      <DayDesk
        head={head}
        lines={lines}
        mode={mode}
        writing={writing}
        hasPhoto={hasPhoto}
        busy={busy}
        error={error}
        scene={scene}
        threads={threads}
        onThread={onThread}
        onSend={onSend}
        onTell={onTell}
        onSavePost={onSavePost}
        onReal={onReal}
        onBack={onBack}
      />
    );
  }
  return (
    <section className="flex flex-col gap-4">
      {head}
      <ol className="flex flex-col" aria-live="polite">
        {lines.map((l) => (
          <Line
            key={l.id}
            line={l}
            mode={mode}
            hasPhoto={hasPhoto}
            busy={busy === l.id}
            onOpen={() => onOpen(l.id)}
            onSend={() => onSend(l.id)}
            onTell={(answer) => onTell(l.id, answer)}
            onSave={(change) => onSavePost(l.id, change)}
          />
        ))}
      </ol>
      {writing && (
        <p role="status" className="text-ink-3 text-sm">
          {WORDS.stillWriting}
        </p>
      )}
      <Note text={error} />
      {toldCard}
      <button type="button" className={`${PRIMARY} w-full`} onClick={onReal}>
        {WORDS.real}
      </button>
      <button type="button" className={`${QUIET} self-center`} onClick={onBack}>
        {EXTRA_WORDS.back}
      </button>
    </section>
  );
}
