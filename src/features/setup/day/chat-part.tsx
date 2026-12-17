"use client";

import { ArrowUp } from "lucide-react";
import { useState } from "react";
import { PRIMARY, QUIET } from "../setup-frame";
import { canReply, CHAT_CLOSING, quickReplies, type ChatTurn } from "../try-first";
import { askInDay } from "./actions";
import { EXTRA_WORDS, lineHeading, SLOT_TIME, WORDS, type LineView } from "./day";
import { Bubble, Note, Preview, Title, WritingBars } from "./parts";

// Screen 5, "Be the customer": the conversation approved on 16 Dec, inside a message of the day. The
// day's own question is the first of 3; the quick replies are the day's other questions.

export const threadOf = (line: LineView): ChatTurn[] => [
  { from: "customer", text: line.question },
  { from: "business", text: line.reply ?? "" },
];

export function ChatPart({
  line,
  thread,
  others,
  onThread,
  onBack,
}: {
  line: LineView;
  /** Kept by the day, so going back and opening it again shows the same conversation. */
  thread: ChatTurn[];
  others: string[];
  onThread: (thread: ChatTurn[]) => void;
  onBack: () => void;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [error, setError] = useState<string | null>(null);

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || pending || !canReply(thread)) return;
    setError(null);
    setPending(question);
    const r = await askInDay({ question, history: thread }).catch(() => null);
    setPending(null);
    if (!r?.ok) {
      setReply(question);
      setError(EXTRA_WORDS.failed);
      return;
    }
    setReply("");
    onThread([
      ...thread,
      { from: "customer", text: question },
      { from: "business", text: r.reply },
    ]);
  };

  const quick = quickReplies(others, thread);
  return (
    <section className="flex flex-col gap-4">
      <Preview />
      <Title>
        <span className="text-ink-2 font-sans text-[15px] font-medium">
          {lineHeading(line, true)} · {SLOT_TIME[line.slot]}
        </span>
      </Title>
      <div className="flex flex-col gap-2" aria-live="polite">
        {thread.map((turn, i) => (
          <Bubble key={i} from={turn.from === "customer" ? "customer" : "waggle"}>
            {turn.text}
          </Bubble>
        ))}
        {pending ? (
          <>
            <Bubble from="customer">{pending}</Bubble>
            <WritingBars />
            <span role="status" className="text-ink-3 text-[13px]">
              Waggle is typing…
            </span>
          </>
        ) : (
          <span className="text-ink-3 text-[13px]">{WORDS.fromShown}</span>
        )}
      </div>
      {canReply(thread) ? (
        <div className="flex flex-col gap-2.5">
          {quick.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {quick.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={!!pending}
                  onClick={() => void send(q)}
                  className="border-line-strong bg-surface text-ink min-h-11 cursor-pointer rounded-full border px-3.5 text-left text-sm"
                >
                  {q}
                </button>
              ))}
            </div>
          )}
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send(reply);
            }}
          >
            <input
              aria-label={WORDS.replyAs}
              placeholder={WORDS.replyAs}
              value={reply}
              maxLength={300}
              disabled={!!pending}
              onChange={(e) => setReply(e.target.value)}
              className="field min-w-0 flex-1"
            />
            <button
              type="submit"
              aria-label={WORDS.send}
              disabled={!!pending || !reply.trim()}
              aria-busy={!!pending}
              className={`${PRIMARY} size-11 shrink-0 p-0`}
            >
              <ArrowUp className="size-5" aria-hidden strokeWidth={2.5} />
            </button>
          </form>
          <Note text={error} />
        </div>
      ) : (
        <p className="text-ink text-[15px]">
          {CHAT_CLOSING} <span className="font-semibold">{WORDS.trust}</span>
        </p>
      )}
      <button type="button" className={`${QUIET} self-center`} onClick={onBack}>
        {WORDS.backToDay}
      </button>
    </section>
  );
}
