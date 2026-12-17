"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { PRIMARY, QUIET, SECONDARY } from "../setup-frame";
import { CHECK_WITH_OWNER, type ChatTurn } from "../try-first";
import { Chat, threadOf } from "./chat-part";
import { EXTRA_WORDS, isWriting, WORDS, type LineView } from "./day";
import type { DayMode } from "./day-part";
import { CLEAR_OF_FEEDBACK, OK, Post, QUIET_LINE, Tell, When } from "./day-pieces";
import { Bubble, Hexagon, Note, WritingBars } from "./parts";
import type { Scene } from "./place";
import { DayScene } from "./place-art";

// Screen 4 on a computer (board RDayDesktop, approved 17 Dec): the whole day on one screen. The
// moments on the left, the one that's open on the right, under their own place at that hour. One
// thing to do at a time: after Send or Looks good the next moment opens by itself, and "Put Waggle
// on my messages" turns honey once the last one has been seen.

/** "You tapped Send" is seen for this long before the next moment opens. */
const NEXT_MS = 1_200;
/** Longer after Tell Waggle: the answer it wrote from that is worth reading. */
const NEXT_TOLD_MS = 4_000;

/** What a row says once it's dealt with, or null. */
function doneWords(line: LineView, mode: DayMode): string | null {
  if (isWriting(line)) return null;
  if (line.channel === "post") return line.approved ? EXTRA_WORDS.approved : null;
  if (line.needsOwner) return line.reply ? WORDS.knows : null;
  if (mode === "own") return line.slot === "night" ? WORDS.answeredNight : WORDS.answered;
  return line.sent ? WORDS.sent : null;
}

/** Whether the open moment has a button of its own: Send, Looks good or Tell Waggle. */
function wantsOwner(line: LineView, mode: DayMode): boolean {
  if (isWriting(line) || doneWords(line, mode)) return false;
  return line.channel === "post" || line.needsOwner || line.slot !== "night";
}

function Moment({
  line,
  mode,
  hasPhoto,
  on,
  onPick,
}: {
  line: LineView;
  mode: DayMode;
  hasPhoto: boolean;
  on: boolean;
  onPick: () => void;
}) {
  const done = doneWords(line, mode);
  // The post's first words, once it has them; until then (and for a message) what it's about.
  const says = line.channel === "post" ? line.reply : line.question;
  return (
    <li>
      <button
        type="button"
        aria-current={on ? "true" : undefined}
        onClick={onPick}
        className={cn(
          "flex min-h-[56px] w-full cursor-pointer items-start gap-3 rounded-[13px] border-[1.5px] px-3 py-2 text-left transition-colors duration-150 [@media(max-height:700px)]:min-h-[48px] [@media(max-height:700px)]:py-1",
          on ? "border-honey bg-surface" : "hover:bg-subtle border-transparent",
        )}
      >
        <Hexagon
          className={cn(
            "mt-[3px]",
            line.needsOwner ? "bg-danger" : line.slot === "night" ? "bg-ink" : "bg-honey",
          )}
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <When line={line} hasPhoto={hasPhoto} />
          <span className="flex min-w-0 items-center gap-2">
            {isWriting(line) ? (
              <span
                aria-hidden
                className="bg-line my-1.5 block h-2.5 w-3/4 animate-pulse rounded-full motion-reduce:animate-none"
              />
            ) : (
              <span className="min-w-0 flex-1 truncate text-sm">{says}</span>
            )}
            {done && <span className={cn(OK, "shrink-0 text-xs")}>{done}</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

export function DayDesk({
  head,
  lines,
  mode,
  writing,
  hasPhoto,
  busy,
  error,
  scene,
  threads,
  onThread,
  onSend,
  onTell,
  onSavePost,
  onReal,
  onBack,
}: {
  /** PREVIEW, the title and the two ways to reply. */
  head: ReactNode;
  lines: LineView[];
  mode: DayMode;
  /** The rest is still being written. */
  writing: boolean;
  hasPhoto: boolean;
  busy: string | null;
  error: string | null;
  scene: Scene | null;
  threads: Readonly<Record<string, ChatTurn[]>>;
  onThread: (id: string, thread: ChatTurn[]) => void;
  onSend: (id: string) => void;
  onTell: (id: string, answer: string) => void;
  onSavePost: (id: string, change: { text?: string; approve?: boolean }) => void;
  onReal: () => void;
  onBack: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const line = lines.find((l) => l.id === picked) ?? lines[0];
  const last = lines.at(-1);
  const [seenLast, setSeenLast] = useState(false);
  const open = (id: string) => {
    setPicked(id);
    if (id === last?.id) setSeenLast(true);
  };

  const card = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const pick = (id: string) => {
    // Their own hand wins over the next one opening by itself.
    clearTimeout(timer.current);
    open(id);
  };
  const thenNext = (id: string, ms = NEXT_MS) => {
    const next = lines[lines.findIndex((l) => l.id === id) + 1];
    clearTimeout(timer.current);
    if (!next) return;
    timer.current = setTimeout(() => {
      open(next.id);
      // The button they used is gone: the keyboard and a screen reader go on with what opened.
      card.current?.focus({ preventScroll: true });
    }, ms);
  };

  // Told just now: once Waggle's answer is there, and has been read, the next moment.
  const told = useRef<string | null>(null);
  const answered = line?.needsOwner && !!line.reply ? line.id : null;
  useEffect(() => {
    if (!answered || told.current !== answered) return;
    told.current = null;
    thenNext(answered, NEXT_TOLD_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the answer arrives
  }, [answered]);

  if (!line) return null;
  // The way on stands out at the end of the day, and never while the open moment wants something.
  const real = (seenLast || lines.length === 1) && !wantsOwner(line, mode);
  return (
    <section className="-my-4 grid grid-cols-[400px_minmax(0,1fr)] items-start gap-7">
      <div className="flex min-w-0 flex-col gap-2.5 [@media(max-height:700px)]:gap-1.5">
        {head}
        <ol className="flex flex-col gap-0.5" aria-live="polite">
          {lines.map((l) => (
            <Moment
              key={l.id}
              line={l}
              mode={mode}
              hasPhoto={hasPhoto}
              on={l.id === line.id}
              onPick={() => pick(l.id)}
            />
          ))}
        </ol>
        {writing && (
          <p role="status" className="text-ink-3 text-sm">
            {WORDS.stillWriting}
          </p>
        )}
        <Note text={error} />
        {/* Set apart: it goes on from the day, it isn't about the last message. */}
        <div className="border-line flex flex-col gap-0.5 border-t pt-3 [@media(max-height:700px)]:mt-0 [@media(max-height:700px)]:pt-2">
          <button
            type="button"
            className={cn(real ? PRIMARY : SECONDARY, "w-full shrink-0")}
            onClick={onReal}
          >
            {WORDS.real}
          </button>
          <button type="button" className={cn(QUIET, "self-center")} onClick={onBack}>
            {EXTRA_WORDS.back}
          </button>
        </div>
      </div>
      {/* As tall as the window allows; a short one makes the picture shorter, never the messages. */}
      <div className="border-line bg-surface flex h-[clamp(500px,calc(100dvh-7.5rem),660px)] min-w-0 flex-col overflow-hidden rounded-[20px] border">
        {scene && (
          <div className="min-h-[130px] flex-[0_1_250px] overflow-hidden">
            <DayScene slot={line.slot} scene={scene} />
          </div>
        )}
        <div
          ref={card}
          tabIndex={-1}
          className="flex min-h-[340px] flex-1 flex-col gap-3 px-7 pt-5 pb-6 outline-none"
        >
          <When line={line} hasPhoto={hasPhoto} />
          <Opened
            key={line.id}
            line={line}
            mode={mode}
            busy={busy === line.id}
            thread={threads[line.id]}
            onThread={(t) => onThread(line.id, t)}
            onSend={() => {
              onSend(line.id);
              thenNext(line.id);
            }}
            onTell={(answer) => {
              told.current = line.id;
              onTell(line.id, answer);
            }}
            onSave={(change) => {
              onSavePost(line.id, change);
              if (change.approve) thenNext(line.id);
            }}
          />
        </div>
      </div>
    </section>
  );
}

/** The open moment: a message with its conversation, a comment, the post, or the owner's one. */
function Opened({
  line,
  mode,
  busy,
  thread,
  onThread,
  onSend,
  onTell,
  onSave,
}: {
  line: LineView;
  mode: DayMode;
  busy: boolean;
  thread: ChatTurn[] | undefined;
  onThread: (thread: ChatTurn[]) => void;
  onSend: () => void;
  onTell: (answer: string) => void;
  onSave: (change: { text?: string; approve?: boolean }) => void;
}) {
  if (line.channel === "post") {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Post line={line} busy={busy} onSave={onSave} beside />
      </div>
    );
  }
  if (isWriting(line)) {
    return (
      <>
        <Bubble from="customer">{line.question}</Bubble>
        <WritingBars />
      </>
    );
  }
  const night = line.slot === "night";
  const done = doneWords(line, mode);
  const status = done ? (
    <p className={OK}>{done}</p>
  ) : night && !line.needsOwner ? (
    <p className={QUIET_LINE}>{WORDS.readyNight}</p>
  ) : null;
  const action = !done && !night && !line.needsOwner && (
    <button type="button" className={PRIMARY} onClick={onSend}>
      {WORDS.send}
    </button>
  );
  // A message Waggle answered is a conversation (5).
  if (line.channel === "message" && !line.needsOwner && line.reply) {
    return (
      <Chat
        thread={thread ?? threadOf(line)}
        others={[]}
        onThread={onThread}
        inDay={{ status, action }}
      />
    );
  }
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto">
        <Bubble from="customer">{line.question}</Bubble>
        {line.reply && <Bubble from="waggle">{line.reply}</Bubble>}
        {/* On its own, the customer hears back (board RNotSkipped). */}
        {!line.reply && line.needsOwner && mode === "own" && (
          <Bubble from="waggle">{CHECK_WITH_OWNER}</Bubble>
        )}
        {line.channel === "comment" && !line.needsOwner && (
          <p className={QUIET_LINE}>{WORDS.privateToo}</p>
        )}
        {line.needsOwner && !line.reply && (
          <p className="text-danger text-sm font-semibold">{WORDS.wontGuess}</p>
        )}
        {status}
        {line.told && (
          <p className="text-ink-2 flex flex-col text-sm break-words">
            <span className="text-ink-3 text-[13px]">{WORDS.told}</span>
            {line.told}
          </p>
        )}
      </div>
      {line.needsOwner && !line.reply && (
        <div className={CLEAR_OF_FEEDBACK}>
          <Tell question={line.question} busy={busy} onTell={onTell} shown />
        </div>
      )}
      {action && <div className="flex">{action}</div>}
    </>
  );
}
