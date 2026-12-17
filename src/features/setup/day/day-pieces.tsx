"use client";

import { useState } from "react";
import { cn } from "cn";
import { PRIMARY, QUIET, SECONDARY } from "../setup-frame";
import { ANSWER_MAX, EXTRA_WORDS, lineHeading, SLOT_TIME, WORDS, type LineView } from "./day";
import { WritingBars } from "./parts";

// The day's pieces that the phone's one column (day-part.tsx) and a computer's one screen
// (day-desk.tsx) share: Tell Waggle, the post, and "3:00 PM · Your next post".

/** The day's card reaches under the floating Feedback button until the window is wide enough. */
export const CLEAR_OF_FEEDBACK = "max-[1420px]:pr-24";

export const OK = "text-success text-[13px] font-semibold";
export const QUIET_LINE = "text-ink-3 text-[13px]";

export function Tell({
  question,
  busy,
  onTell,
  shown = false,
}: {
  question: string;
  busy: boolean;
  onTell: (answer: string) => void;
  /** The field is there already (a computer). */
  shown?: boolean;
}) {
  const [open, setOpen] = useState(shown);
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
        autoFocus={!shown}
        aria-label={question}
        rows={shown ? 1 : 2}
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

export function Post({
  line,
  busy,
  onSave,
  beside = false,
}: {
  line: LineView;
  busy: boolean;
  onSave: (change: { text?: string; approve?: boolean }) => void;
  /** On a computer: the words beside the photo, in the day's own card. */
  beside?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div
      className={cn(
        beside
          ? line.photo && "grid grid-cols-[minmax(0,236px)_minmax(0,1fr)] items-start gap-6"
          : "border-line bg-surface flex flex-col gap-3 rounded-2xl border p-3",
      )}
    >
      {line.photo && (
        // eslint-disable-next-line @next/next/no-img-element -- the owner's own photo
        <img
          src={line.photo}
          alt=""
          className={cn(
            "w-full rounded-xl object-cover",
            beside ? "aspect-[6/5]" : "max-h-[360px]",
          )}
        />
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
        <div className="flex min-w-0 flex-col gap-3">
          <p
            className={cn(
              "text-ink break-words whitespace-pre-wrap",
              beside ? "text-base" : "text-[15px]",
            )}
          >
            {line.reply}
          </p>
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
        </div>
      )}
    </div>
  );
}

/** "3:00 PM · Your next post". */
export const When = ({ line, hasPhoto }: { line: LineView; hasPhoto: boolean }) => (
  <span className="text-ink-2 text-[13px]">
    <b className="text-ink font-semibold">{SLOT_TIME[line.slot]}</b> · {lineHeading(line, hasPhoto)}
  </span>
);
