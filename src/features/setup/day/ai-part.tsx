"use client";

import { useState } from "react";
import { PRIMARY, QUIET, SECONDARY } from "../setup-frame";
import { EXTRA_WORDS, WORDS } from "./day";
import { Note, Title } from "./parts";

// Screen 2b, "Ask my AI" (approved 17 Dec): the prompt of "Set up with your AI", copied into any AI,
// and its answer pasted back. No account to link. "Show me my day" adds it and goes straight on.

export function AiPart({
  prompt,
  max,
  busy,
  error,
  onAdd,
  onBack,
}: {
  prompt: string;
  max: number;
  busy: boolean;
  error: { text: string; nudge?: boolean } | null;
  onAdd: (answer: string) => void;
  onBack: () => void;
}) {
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  // Where copying isn't allowed (some in-app browsers), the prompt shows, to copy by hand.
  const [byHand, setByHand] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setByHand(true);
    }
  };
  return (
    <section className="flex flex-col gap-4">
      <Title wide>{WORDS.ai}</Title>
      <div className="border-line bg-surface flex flex-col gap-2.5 rounded-2xl border p-4">
        <h2 className="text-[15px] font-semibold">{WORDS.aiCopyTitle}</h2>
        {byHand ? (
          <textarea
            readOnly
            autoFocus
            aria-label={WORDS.aiCopyTitle}
            rows={8}
            value={prompt}
            onFocus={(e) => e.target.select()}
            className="field text-[13px]"
          />
        ) : (
          <p className="text-ink-3 text-[13px]">{WORDS.aiCopySub}</p>
        )}
        <button type="button" className={`${SECONDARY} w-full`} onClick={() => void copy()}>
          <span aria-live="polite">{copied ? "Copied" : WORDS.aiCopy}</span>
        </button>
      </div>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() && !busy) onAdd(text);
        }}
      >
        <div className="border-line bg-surface flex flex-col gap-2.5 rounded-2xl border p-4">
          <label htmlFor="day-ai-answer" className="text-[15px] font-semibold">
            {WORDS.aiPaste}
          </label>
          <textarea
            id="day-ai-answer"
            rows={5}
            value={text}
            maxLength={max}
            onChange={(e) => setText(e.target.value)}
            className="field"
          />
        </div>
        {error && <Note text={error.text} nudge={error.nudge} />}
        <button
          type="submit"
          className={`${PRIMARY} w-full`}
          disabled={busy || !text.trim()}
          aria-busy={busy}
        >
          {WORDS.go}
        </button>
      </form>
      <button type="button" className={`${QUIET} self-center`} onClick={onBack}>
        {EXTRA_WORDS.back}
      </button>
    </section>
  );
}
