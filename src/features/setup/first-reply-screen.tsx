"use client";

import { Check } from "lucide-react";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { sendSetupReplies } from "./actions";
import { PRIMARY, QUIET, ScreenButton } from "./setup-frame";

// Card-first onboarding, the first real reply (board "Card-first onboarding", 7 · approved 30
// Nov: its own screen right after reading). One real missed DM (the newest that can still be
// answered, else a comment; card-first.ts's pickFirstReply): the customer's first name, their
// message, Waggle's reply (already written) typing itself out in about 1.5 s, and Send it, which
// goes through the normal approval (sendSetupReplies → Send all: policy(), idempotency key, undo
// window, audit). Feedback in place, no toasts. Reduced motion: the reply shows whole.

const REDUCE = "(prefers-reduced-motion: reduce)";
const subscribeMotion = (cb: () => void) => {
  const m = window.matchMedia(REDUCE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
const TYPE_MS = 1500;

export function FirstReplyScreen({
  name,
  ago,
  message,
  reply,
  pair,
  more,
}: {
  /** The customer's first name only ("Maya"), or "A customer". */
  name: string;
  /** "3 days ago". */
  ago: string;
  message: string;
  /** Waggle's reply, as written (the draft). */
  reply: string;
  /** "itemId:draftId", for Send it. */
  pair: string;
  /** "+ 6 more missed DMs", or null. */
  more: string | null;
}) {
  const reduced = useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(REDUCE).matches,
    () => false,
  );
  const chars = Array.from(reply);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const started = Date.now();
    const id = setInterval(() => {
      const f = Math.min(1, (Date.now() - started) / TYPE_MS);
      setShown(Math.round(chars.length * f));
      if (f >= 1) clearInterval(id);
    }, 50);
    return () => clearInterval(id);
  }, [reduced, chars.length]);
  const typed = reduced ? chars.length : shown;
  const done = typed >= chars.length;

  const [sending, start] = useTransition();
  const [state, setState] = useState<{ error?: string; sent?: boolean }>({});
  const send = () =>
    start(async () => {
      const r = await sendSetupReplies({ pairs: [pair], next: "chat" }).catch(() => ({
        error: "Couldn’t send it. Please try again.",
      }));
      if ("error" in r && r.error) setState({ error: r.error });
      else if ("sent" in r && (r.sent ?? 0) > 0) setState({ sent: true });
      else setState({ error: "It couldn’t go out from here. It’s waiting in your Inbox." });
    });

  return (
    <div className="flex flex-1 flex-col gap-3.5">
      <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
        {name} asked {ago}
      </h1>
      <div className="flex flex-col gap-2" aria-live="polite">
        <p className="border-line bg-surface m-0 max-w-[85%] self-start rounded-[14px] rounded-bl-[4px] border px-3 py-2 text-[15px] whitespace-pre-wrap">
          {message}
        </p>
        <p className="bg-ink text-surface m-0 max-w-[85%] self-end rounded-[14px] rounded-br-[4px] px-3 py-2 text-[15px] whitespace-pre-wrap">
          {chars.slice(0, typed).join("")}
          {!done && (
            <span
              aria-hidden
              className="bg-honey ml-0.5 inline-block h-[1em] w-[2px] align-middle"
            />
          )}
        </p>
        <span className="text-ink-3 self-end text-[12px]">
          Written by Waggle from your business info. Nothing is sent without your OK.
        </span>
      </div>

      {state.sent ? (
        <div className="part-in flex flex-col gap-3">
          <p
            role="status"
            className="border-success/25 bg-success-soft text-success m-0 flex items-center gap-2 rounded-xl border px-3 py-2.5 text-[14px] font-semibold"
          >
            <Check className="tick-pop size-4" aria-hidden /> On its way to {name}.
          </p>
          <ScreenButton to="chat" className={PRIMARY}>
            Next: a few answers
          </ScreenButton>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={send}
            disabled={sending || !done}
            aria-busy={sending}
            className={`${PRIMARY} w-full`}
          >
            {sending ? "Sending…" : "Send it"}
          </button>
          {state.error && (
            <p role="alert" className="text-danger m-0 text-center text-sm">
              {state.error}
            </p>
          )}
          {more && <span className="text-ink-2 text-center text-[13.5px]">{more}</span>}
          <span className="flex justify-center">
            <ScreenButton to="chat" className={QUIET}>
              Not now
            </ScreenButton>
          </span>
        </div>
      )}
    </div>
  );
}
