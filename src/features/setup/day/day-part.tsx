"use client";

import { useState } from "react";
import { cn } from "cn";
import { PRIMARY, QUIET, SECONDARY } from "../setup-frame";
import {
  ANSWER_MAX,
  dayTitle,
  EXTRA_WORDS,
  isWriting,
  lineHeading,
  onItsOwnLine,
  shownLines,
  SLOT_TIME,
  WORDS,
  type LineView,
} from "./day";
import { CHECK_WITH_OWNER } from "../try-first";
import { Bubble, Hexagon, Note, Preview, Title, useMedia, WritingBars } from "./parts";

// Screen 4, "Your {weekday} with Waggle", and 6, Tell Waggle: finished work in the order of the
// day, each line as soon as it's ready (4a), only as long as what's known allows (4b). It opens on
// "Ask me first", which is what Free does; "Reply on its own" shows the same day answered, with the
// plan said plainly and nothing to buy (4c). Send changes only this preview.

export type DayMode = "ask" | "own";

const OK = "text-success text-[13px] font-semibold";
const QUIET_LINE = "text-ink-3 text-[13px]";

function Tell({
  question,
  busy,
  onTell,
}: {
  question: string;
  busy: boolean;
  onTell: (answer: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  if (!open) {
    return (
      <button type="button" className={`${SECONDARY} self-start`} onClick={() => setOpen(true)}>
        {WORDS.tell}
      </button>
    );
  }
  return (
    <form
      className="flex flex-col gap-2 sm:flex-row"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim() && !busy) onTell(value);
      }}
    >
      <textarea
        autoFocus
        aria-label={question}
        rows={2}
        value={value}
        maxLength={ANSWER_MAX}
        disabled={busy}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (value.trim() && !busy) onTell(value);
          }
        }}
        className="field min-w-0 flex-1 resize-none"
      />
      <button
        type="submit"
        className={`${PRIMARY} self-start`}
        disabled={busy || !value.trim()}
        aria-busy={busy}
      >
        {WORDS.tell}
      </button>
    </form>
  );
}

function Post({
  line,
  busy,
  onSave,
}: {
  line: LineView;
  busy: boolean;
  onSave: (change: { text?: string; approve?: boolean }) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="border-line bg-surface flex flex-col gap-3 rounded-2xl border p-3">
      {line.photo && (
        // eslint-disable-next-line @next/next/no-img-element -- the owner's own photo
        <img src={line.photo} alt="" className="max-h-[360px] w-full rounded-xl object-cover" />
      )}
      {line.reply === null ? (
        <WritingBars />
      ) : draft !== null ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!draft.trim()) return;
            onSave({ text: draft });
            setDraft(null);
          }}
        >
          <textarea
            autoFocus
            aria-label={WORDS.changeIt}
            rows={5}
            value={draft}
            maxLength={2200}
            onChange={(e) => setDraft(e.target.value)}
            className="field"
          />
          <span className="flex gap-2">
            <button type="submit" className={PRIMARY} disabled={busy || !draft.trim()}>
              {EXTRA_WORDS.save}
            </button>
            <button type="button" className={QUIET} onClick={() => setDraft(null)}>
              {EXTRA_WORDS.cancel}
            </button>
          </span>
        </form>
      ) : (
        <>
          <p className="text-ink text-[15px] break-words whitespace-pre-wrap">{line.reply}</p>
          {line.approved && <p className={OK}>{EXTRA_WORDS.approved}</p>}
          <span className="flex flex-wrap gap-2">
            {!line.approved && (
              <button
                type="button"
                className={PRIMARY}
                disabled={busy}
                onClick={() => onSave({ approve: true })}
              >
                {WORDS.looksGood}
              </button>
            )}
            <button type="button" className={SECONDARY} onClick={() => setDraft(line.reply)}>
              {WORDS.changeIt}
            </button>
          </span>
        </>
      )}
    </div>
  );
}

/** "3:00 PM · Your next post". */
const When = ({ line, hasPhoto }: { line: LineView; hasPhoto: boolean }) => (
  <span className="text-ink-2 text-[13px]">
    <b className="text-ink font-semibold">{SLOT_TIME[line.slot]}</b> · {lineHeading(line, hasPhoto)}
  </span>
);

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

export function DayPart({
  day,
  mode,
  onMode,
  timeUp,
  busy,
  error,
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
  // On a computer the post has the right side, with Make this real under it (board).
  const wide = useMedia("(min-width: 1024px)");
  const post = wide ? lines.find((l) => l.channel === "post") : undefined;
  const real = (
    <button type="button" className={`${PRIMARY} w-full`} onClick={onReal}>
      {WORDS.real}
    </button>
  );
  const toldCard = told && (
    <div className="border-ink bg-surface flex flex-col gap-0.5 rounded-[14px] border-2 p-3.5">
      <span className="text-ink-3 text-[13px]">{WORDS.told}</span>
      <p className="text-ink text-[15px] break-words">{told}</p>
    </div>
  );
  return (
    <section className="flex flex-col gap-4">
      <div className={cn("grid gap-x-7 gap-y-4", post && "grid-cols-[400px_minmax(0,1fr)]")}>
        <div className="flex min-w-0 flex-col gap-4">
          <Preview />
          <div className="flex flex-col gap-1.5">
            <Title>{dayTitle(day.weekday)}</Title>
            <p className="text-ink-2 text-[15px]">{WORDS.made}</p>
          </div>
          <div
            className="segmented !grid w-full grid-cols-2"
            role="group"
            aria-label={dayTitle(day.weekday)}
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
          <ol className="flex flex-col" aria-live="polite">
            {lines
              .filter((l) => l !== post)
              .map((l) => (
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
          {!post && toldCard}
          {!post && real}
        </div>
        {post && (
          <div className="flex min-w-0 flex-col gap-3">
            <When line={post} hasPhoto={hasPhoto} />
            <Post
              line={post}
              busy={busy === post.id}
              onSave={(change) => onSavePost(post.id, change)}
            />
            <div className="mt-auto flex flex-col gap-3 pt-3">
              {toldCard}
              {real}
            </div>
          </div>
        )}
      </div>
      <button type="button" className={`${QUIET} self-center`} onClick={onBack}>
        {EXTRA_WORDS.back}
      </button>
    </section>
  );
}
