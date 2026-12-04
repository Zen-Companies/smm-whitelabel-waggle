"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check } from "lucide-react";
import type { CatchUpProgress } from "@/features/catch-up/reveal-data";
import { carryOnWithCommentsAction, checkMessagesAgainAction } from "./messages-access-actions";
import { PRIMARY, QUIET, ScreenTitle } from "./setup-frame";

// Onboarding fix 4 (board "Fix 4 · We couldn't read your messages", approved 4 Dec): shown instead
// of "Your page is quiet" when Instagram kept the messages private. The fix steps (the words of
// the reading screen's old panel), Check again (in place: "Still off…", never a toast) and Carry
// on with comments only. Then, once access is on, "Reading your messages from the last 30 days…".

const STEPS: { n: number; lead: string; what: string }[] = [
  { n: 1, lead: "In Instagram, open", what: "Settings" },
  { n: 2, lead: "Messages and story replies →", what: "Message controls" },
  { n: 3, lead: "Turn on", what: "Allow access to messages" },
];

export function MessagesOffView() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<"check" | "comments" | null>(null);
  const [line, setLine] = useState<{ text: string; alert: boolean } | null>(null);

  const checkAgain = () =>
    start(async () => {
      setBusy("check");
      setLine(null);
      const r = await checkMessagesAgainAction().catch(() => ({
        error: "Waggle couldn’t check just now. Try again in a minute.",
      }));
      setBusy(null);
      if ("error" in r) setLine({ text: r.error, alert: true });
      else if (r.state === "off") {
        setLine({ text: "Still off. It can take a minute after you switch it on.", alert: false });
      } else router.refresh();
    });

  const commentsOnly = () =>
    start(async () => {
      setBusy("comments");
      setLine(null);
      const r = await carryOnWithCommentsAction().catch(() => ({
        error: "Couldn’t save. Try again.",
      }));
      setBusy(null);
      if (r.error) setLine({ text: r.error, alert: true });
      else router.refresh();
    });

  return (
    <div className="mx-auto flex w-full max-w-[608px] flex-col gap-3.5">
      <ScreenTitle
        title="Waggle read your comments, but Instagram kept your messages private"
        sub="Turn on message access and Waggle reads your last 30 days of messages too. It takes a minute in the Instagram app."
      />
      <ol className="card m-0 flex list-none flex-col gap-3 p-4">
        {STEPS.map((s) => (
          <li key={s.n} className="flex items-center gap-3 text-[14px]">
            <span
              aria-hidden
              className="bg-honey-tint text-honey-text inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold"
            >
              {s.n}
            </span>
            <span>
              {s.lead} <b className="font-semibold">{s.what}</b>
            </span>
          </li>
        ))}
      </ol>
      {line && (
        <p
          role={line.alert ? "alert" : "status"}
          className={line.alert ? "text-danger m-0 text-[13.5px]" : "text-ink-2 m-0 text-[13.5px]"}
        >
          {line.text}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <button
          type="button"
          className={`${QUIET} mr-auto`}
          disabled={pending}
          onClick={commentsOnly}
        >
          <span className="hidden sm:inline">
            {busy === "comments" ? "Saving…" : "Carry on with comments only"}
          </span>
          <span className="sm:hidden">{busy === "comments" ? "Saving…" : "Comments only"}</span>
        </button>
        <button type="button" className={PRIMARY} disabled={pending} onClick={checkAgain}>
          {busy === "check" ? "Checking…" : "Check again"}
        </button>
      </div>
    </div>
  );
}

/** Message access is on: the same read is reading the 30 days of messages. */
export function MessagesReadingView({ progress }: { progress: CatchUpProgress }) {
  const comments = progress.commentsFound;
  const messages = progress.messagesFound;
  return (
    <div className="mx-auto flex w-full max-w-[608px] flex-col gap-3.5" aria-live="polite">
      <ScreenTitle
        title="Reading your messages from the last 30 days…"
        sub="Message access is on. Comments are done; messages are coming in now."
      />
      <span className="text-ink-3 text-[13px]">usually a few minutes</span>
      <ul className="card m-0 flex list-none flex-col gap-2 p-4 text-[14px]">
        <li className="flex items-center gap-2">
          <Check className="text-success size-4" strokeWidth={3} aria-hidden />
          {comments} {comments === 1 ? "comment" : "comments"} read
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="bg-honey size-2 animate-pulse rounded-full" />
          {messages} {messages === 1 ? "message" : "messages"} so far
        </li>
      </ul>
      <p className="text-ink-3 m-0 text-[13px]">You can close this. Waggle keeps reading.</p>
    </div>
  );
}
