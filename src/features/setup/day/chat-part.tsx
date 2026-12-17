"use client";

import { ArrowUp } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { PRIMARY, QUIET } from "../setup-frame";
import { canReply, CHAT_CLOSING, quickReplies, type ChatTurn } from "../try-first";
import { askInDay } from "./actions";
import { EXTRA_WORDS, lineHeading, SLOT_TIME, WORDS, type LineView } from "./day";
import { CLEAR_OF_FEEDBACK } from "./day-pieces";
import { Bubble, Note, Preview, Title, WritingBars } from "./parts";

// Screen 5, "Be the customer": the conversation approved on 16 Dec, inside a message of the day. The
// day's own question is the first of 3; the quick replies are the day's other questions. On a
// computer it's inside the day itself (day-desk.tsx), so Chat stands on its own.

export const threadOf = (line: LineView): ChatTurn[] => [
  { from: "customer", text: line.question },
  { from: "business", text: line.reply ?? "" },
];

export function Chat({
  thread,
  others,
  onThread,
  inDay,
}: {
  thread: ChatTurn[];
  others: string[];
  onThread: (thread: ChatTurn[]) => void;
  /** In the day's card: what's under the last reply, and Send beside the field. */
  inDay?: { status: ReactNode; action: ReactNode };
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

  // The card keeps its size: a longer conversation scrolls inside it, the newest in view.
  const within = !!inDay;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (within && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [within, thread.length, pending]);

  const quick = inDay ? [] : quickReplies(others, thread);
  return (
    <>
      <div
        ref={box}
        className={cn("flex flex-col gap-2", inDay && "min-h-0 flex-1 overflow-y-auto")}
        aria-live="polite"
      >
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
          (inDay?.status ?? <span className="text-ink-3 text-[13px]">{WORDS.fromShown}</span>)
        )}
      </div>
      {canReply(thread) ? (
        <div className={cn("flex flex-col gap-2.5", inDay && CLEAR_OF_FEEDBACK)}>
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
          <div className="flex items-center gap-3">
            {inDay?.action}
            <form
              className="flex min-w-0 flex-1 items-center gap-2"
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
                className={cn(
                  inDay
                    ? // One honey button at a time: Send is.
                      "border-line-strong bg-surface text-ink inline-flex cursor-pointer items-center justify-center rounded-xl border disabled:opacity-50"
                    : PRIMARY,
                  "size-11 shrink-0 p-0",
                )}
              >
                <ArrowUp className="size-5" aria-hidden strokeWidth={2.5} />
              </button>
            </form>
          </div>
          <Note text={error} />
        </div>
      ) : (
        <div className={cn("flex items-center gap-3", inDay && CLEAR_OF_FEEDBACK)}>
          {inDay?.action}
          <p className="text-ink text-[15px]">
            {CHAT_CLOSING} <span className="font-semibold">{WORDS.trust}</span>
          </p>
        </div>
      )}
    </>
  );
}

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
  return (
    <section className="flex flex-col gap-4">
      <Preview />
      <Title>
        <span className="text-ink-2 font-sans text-[15px] font-medium">
          {lineHeading(line, true)} · {SLOT_TIME[line.slot]}
        </span>
      </Title>
      <Chat thread={thread} others={others} onThread={onThread} />
      <button type="button" className={`${QUIET} self-center`} onClick={onBack}>
        {WORDS.backToDay}
      </button>
    </section>
  );
}
