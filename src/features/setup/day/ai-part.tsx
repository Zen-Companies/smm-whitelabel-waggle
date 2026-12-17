"use client";

import { ChevronRight, X } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "cn";
import { Sheet } from "@/components/app/sheet";
import { PRIMARY, SECONDARY } from "../setup-frame";
import { WORDS } from "./day";
import { Note, useMedia } from "./parts";
import { ThingIcon } from "./place-art";

// "Ask my AI" (board RDayAskAi, approved 17 Dec): its own row under the field, because one paste can
// bring most of what Waggle needs. It opens where it is (a sheet on a phone): the prompt of "Set up
// with your AI", copied into any AI, and its answer pasted back. No account to link. The answer
// joins the list like everything else; "Show me my day" stays the one way on.

export interface AskAi {
  prompt: string;
  max: number;
  open: boolean;
  /** Pasted so far: kept when it's closed. */
  text: string;
  /** The prompt was copied, so pasting the answer is what's next. */
  copied: boolean;
  busy: boolean;
  error: { text: string; nudge?: boolean } | null;
  onOpen: () => void;
  onClose: () => void;
  onText: (text: string) => void;
  onCopied: () => void;
  onAdd: () => void;
}

const Name = ({ id, center = false }: { id?: string; center?: boolean }) => (
  <span className={cn("flex min-w-0 flex-col text-left", !center && "flex-1")}>
    <b id={id} className="font-display text-[17px] leading-snug font-semibold">
      {WORDS.ai}
    </b>
    <span className="text-ink-2 text-[13px] leading-snug">{WORDS.aiSub}</span>
  </span>
);

/** The two steps. One honey button at a time: copy, then, with an answer pasted, add. */
function Steps({ ai }: { ai: AskAi }) {
  const id = useId();
  const [justCopied, setJustCopied] = useState(false);
  // Where copying isn't allowed (some in-app browsers), the prompt shows, to copy by hand.
  const [byHand, setByHand] = useState(false);
  const pasted = !!ai.text.trim();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ai.prompt);
      setJustCopied(true);
      setTimeout(() => setJustCopied(false), 2000);
      ai.onCopied();
    } catch {
      setByHand(true);
    }
  };
  return (
    <form
      className="flex flex-col gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (pasted && !ai.busy) ai.onAdd();
      }}
    >
      <div className="flex flex-col gap-2">
        <h3 className="text-[15px] font-semibold">{WORDS.aiCopyTitle}</h3>
        {byHand ? (
          <textarea
            readOnly
            autoFocus
            aria-label={WORDS.aiCopyTitle}
            rows={6}
            value={ai.prompt}
            onFocus={(e) => e.target.select()}
            className="field text-[13px]"
          />
        ) : (
          <p className="text-ink-2 text-[13px]">{WORDS.aiCopySub}</p>
        )}
        <button
          type="button"
          className={cn(ai.copied || pasted ? SECONDARY : PRIMARY, "w-full")}
          onClick={() => void copy()}
        >
          <span aria-live="polite">{justCopied ? "Copied" : WORDS.aiCopy}</span>
        </button>
      </div>
      <div className="border-line flex flex-col gap-2 border-t pt-3.5">
        <label htmlFor={id} className="text-[15px] font-semibold">
          {WORDS.aiPaste}
        </label>
        <textarea
          id={id}
          rows={3}
          value={ai.text}
          maxLength={ai.max}
          onChange={(e) => ai.onText(e.target.value)}
          className="field max-h-40 resize-none"
        />
        {ai.error && <Note text={ai.error.text} nudge={ai.error.nudge} />}
        <button
          type="submit"
          className={`${PRIMARY} w-full`}
          disabled={ai.busy || !pasted}
          aria-busy={ai.busy}
        >
          {WORDS.add}
        </button>
      </div>
    </form>
  );
}

/**
 * The row, or what it opens. Always a row of its own (owner, 17 Dec); once an answer is in (`done`)
 * it no longer glows, so "Show me my day" is what stands out.
 */
export function AskAiRow({ ai, done }: { ai: AskAi; done: boolean }) {
  const title = useId();
  const wide = useMedia("(min-width: 640px)");
  const row = (
    <button
      type="button"
      aria-expanded={ai.open}
      onClick={ai.onOpen}
      className={cn(
        "relative flex min-h-[68px] w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl border-[1.5px] px-8 py-2.5 transition-colors duration-150",
        done ? "border-line-strong bg-surface hover:border-honey" : "border-honey bg-honey-tint",
      )}
    >
      <ThingIcon kind="ai" size={40} />
      <Name center />
      <ChevronRight
        className="text-ink absolute right-2.5 size-5 sm:right-4"
        strokeWidth={2}
        aria-hidden
      />
    </button>
  );
  if (!ai.open) return row;
  if (!wide) {
    return (
      <>
        {row}
        <Sheet labelledBy={title} onClose={ai.onClose}>
          <div className="mb-3.5 flex items-center gap-3 pr-10">
            <ThingIcon kind="ai" size={40} />
            <Name id={title} />
          </div>
          <Steps ai={ai} />
        </Sheet>
      </>
    );
  }
  return (
    <section
      aria-labelledby={title}
      className="border-honey bg-honey-tint flex flex-col gap-3 rounded-2xl border-[1.5px] px-4 pt-2.5 pb-4"
    >
      <div className="flex items-center gap-3.5">
        <ThingIcon kind="ai" size={40} />
        <Name id={title} />
        <button
          type="button"
          aria-label="Close"
          onClick={ai.onClose}
          className="text-ink-2 hover:text-ink -mr-2.5 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg"
        >
          <X className="size-[18px]" strokeWidth={2} aria-hidden />
        </button>
      </div>
      <Steps ai={ai} />
    </section>
  );
}
