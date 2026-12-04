"use client";

import { cn } from "cn";
import { nextQuestion, READ_QUESTIONS, type ReadAnswers, type ReadQuestionKey } from "./quiet-path";
import { PRIMARY } from "./setup-frame";

// Quiet accounts, part 1 (board "A · Reading your last 30 days", approved 4 Dec): while Waggle
// reads, Worker Bee asks 3 quick questions, one at a time, each with chips and Skip. Each tap is
// saved at once (the parent's onAnswer); the counters keep moving the whole time. Board "Reading
// screen: questions first" (approved 4 Dec): the card sits right under the title, and once the
// read is done ReadyLine ("✓ Your read is ready · See what Waggle found") shows under the numbers.

const CHIP =
  "border-line-strong bg-surface text-ink hover:border-ink inline-flex min-h-10 items-center rounded-full border px-3.5 py-1.5 text-left text-sm font-semibold disabled:opacity-60";

export function ReadQuestions({
  answers,
  saving,
  failed,
  onAnswer,
}: {
  answers: ReadAnswers;
  /** A tap is being saved: the chips wait. */
  saving: boolean;
  /** The last tap couldn't be saved. */
  failed: boolean;
  onAnswer: (question: ReadQuestionKey, value: string | null) => void;
}) {
  const key = nextQuestion(answers);
  const at = key ? READ_QUESTIONS.findIndex((q) => q.key === key) : READ_QUESTIONS.length;
  const question = key ? READ_QUESTIONS[at] : null;
  const done = READ_QUESTIONS.slice(0, at).filter((q) => answers[q.key]?.state === "answered");

  return (
    <section
      aria-label="Worker Bee’s quick questions"
      className="border-honey-border bg-surface flex flex-col gap-3 rounded-[18px] border p-4"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[14px] font-semibold">
          <span aria-hidden>🐝 </span>Worker Bee
        </span>
        {question && (
          <>
            <span className="text-ink-3 flex-1 text-[13px] tabular-nums">
              <span className="hidden sm:inline">While I read: 3 quick questions · </span>
              {at + 1} of 3
            </span>
            <button
              type="button"
              disabled={saving}
              className="text-ink-2 hover:text-ink min-h-9 px-1 text-[13px] font-medium disabled:opacity-60"
              onClick={() => onAnswer(question.key, null)}
            >
              Skip
            </button>
          </>
        )}
      </div>

      {done.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {done.map((q) => (
            <li key={q.key} className="text-ink-3 flex flex-wrap items-center gap-2 text-[13px]">
              {q.title}
              <span className="bg-subtle text-ink-2 rounded-full px-2.5 py-0.5 text-[12px] font-semibold">
                {q.options.find((o) => o.value === answers[q.key]?.value)?.label}
              </span>
            </li>
          ))}
        </ul>
      )}

      {question ? (
        <div key={question.key} className="part-in flex flex-col gap-2.5">
          <p className="font-display text-[17px] leading-snug font-semibold">{question.title}</p>
          <div className="flex flex-wrap gap-2">
            {question.options.map((o) => (
              <button
                key={o.value}
                type="button"
                disabled={saving}
                aria-busy={saving}
                className={CHIP}
                onClick={() => onAnswer(question.key, o.value)}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-ink-2 text-[13.5px]">Thanks. That’s all I needed.</p>
      )}

      {failed && (
        <p role="alert" className="text-danger text-[13px]">
          That didn’t save. Tap it again.
        </p>
      )}
    </section>
  );
}

/** Once the read is done: "✓ Your read is ready" and the way on, also while questions remain. */
export function ReadyLine({ onSeeResults }: { onSeeResults: () => void }) {
  return (
    <div
      role="status"
      className="border-honey-border bg-honey-tint part-in flex flex-col gap-2.5 rounded-xl border px-3.5 py-3 sm:flex-row sm:items-center sm:gap-3"
    >
      <span className="flex flex-1 items-center gap-2 text-[14.5px] font-semibold">
        <span
          aria-hidden
          className="bg-success text-surface inline-flex size-[18px] flex-none items-center justify-center rounded-full text-[10px] font-extrabold"
        >
          ✓
        </span>
        Your read is ready
      </span>
      <button type="button" className={cn(PRIMARY, "w-full sm:w-auto")} onClick={onSeeResults}>
        See what Waggle found
      </button>
    </div>
  );
}
