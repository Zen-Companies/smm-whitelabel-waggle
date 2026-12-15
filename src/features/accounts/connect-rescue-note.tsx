"use client";

import { useEffect, useId, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StateMark } from "@/components/app/state-mark";
import { SwitchStepsBody } from "@/features/auth";
import { checkFinishedElsewhere, sendFinishLink } from "./connect-finish-actions";
import { finishSentText, FINISH_LINK_TTL_MS, type FinishPlatform } from "./connect-finish";
import { unfinishedNoteContent } from "./connect-unfinished";
import { WhatHappenedChips } from "./connect-what-happened";

// Connecting on a phone: the rescue (board RPhoneConnectRescue, approved 9 Dec). On a phone, the
// one "Didn't finish?" note for Instagram, Facebook and TikTok: the phone reason, what the platform
// needs with How to switch (the drawn steps, in place), Try again, Finish on my computer (an email
// with a one-time link), and the "What happened?" chips smaller underneath. After sending: "Check
// your email on your computer", in place (no toast, design.md §4); the phone looks every few
// seconds and says "<Platform> is connected" once the computer has finished.

const dismissKey = (id: string) => `waggle:connect-unfinished-dismissed:${id}`;

/** × on a try's note: remembered on this device, for the phone note and today's note alike. */
export function wasNoteDismissed(id: string): boolean {
  try {
    return localStorage.getItem(dismissKey(id)) === "1";
  } catch {
    return false;
  }
}

export function rememberNoteDismissed(id: string): void {
  try {
    localStorage.setItem(dismissKey(id), "1");
  } catch {
    // private window or blocked storage: hidden for this visit only
  }
}

const NOTE =
  "border-honey-border bg-honey-tint flex basis-full flex-col gap-3 rounded-xl border p-3.5 text-sm";
const LINK =
  "text-ink inline-flex min-h-11 cursor-pointer items-center font-semibold underline underline-offset-4 hover:text-ink-2";
const LOOK_EVERY_MS = 6_000;

type Sent = { email: string };
export type Done = { onComputer: boolean };

export function errorText(error: "limit" | "failed"): string {
  return error === "limit"
    ? "That's a few links in an hour. Try again later."
    : "Couldn't send it. Please try again.";
}

/** After sending: looks every few seconds (only while the page is visible) for 30 minutes. */
export function useFinishedElsewhere(
  platform: FinishPlatform,
  on: boolean,
  onDone: (d: Done) => void,
) {
  useEffect(() => {
    if (!on) return;
    let stopped = false;
    const look = async () => {
      if (stopped || document.visibilityState !== "visible") return;
      const r = await checkFinishedElsewhere({ platform }).catch(() => null);
      if (!stopped && r?.connected) {
        stopped = true;
        onDone({ onComputer: r.onComputer });
      }
    };
    const timer = window.setInterval(look, LOOK_EVERY_MS);
    const stop = window.setTimeout(() => window.clearInterval(timer), FINISH_LINK_TTL_MS);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.clearTimeout(stop);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, [platform, on, onDone]);
}

export function PhoneUnfinishedNote({
  platform,
  label,
  attemptId,
  tryAgain,
  onDismiss,
}: {
  platform: FinishPlatform;
  label: string;
  attemptId: string;
  /** Starts the same connect again (the Connect button's start, or a connect form). */
  tryAgain: ReactNode;
  onDismiss: () => void;
}) {
  const router = useRouter();
  const [sent, setSent] = useState<Sent | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<"limit" | "failed" | null>(null);
  const [howOpen, setHowOpen] = useState(false);
  const [answered, setAnswered] = useState(false);
  const [sending, startSending] = useTransition();
  const titleId = useId();
  const howId = useId();
  const content = unfinishedNoteContent(platform, label, true);

  useFinishedElsewhere(platform, !!sent && !done, setDone);
  // Connected: the line shows a moment, then the page shows its normal connected state.
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => router.refresh(), 2_500);
    return () => window.clearTimeout(t);
  }, [done, router]);

  const send = () =>
    startSending(async () => {
      setError(null);
      const r = await sendFinishLink({ platform, attemptId }).catch(() => null);
      if (r?.ok) setSent({ email: r.email });
      else setError(r && !r.ok ? r.error : "failed");
    });

  if (done) {
    return (
      <div role="status" className={NOTE}>
        <p className="text-ink flex items-center gap-2 font-semibold">
          <StateMark state="working" /> {label} is connected
        </p>
        {done.onComputer && <p className="text-ink-2">Finished on your computer.</p>}
      </div>
    );
  }

  if (sent) {
    const words = finishSentText(sent.email, label);
    return (
      <div role="status" aria-labelledby={titleId} className={NOTE}>
        <p id={titleId} className="text-ink font-semibold">
          {words.title}
        </p>
        <p className="text-ink-2">{words.body}</p>
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
        <div>
          <Button type="button" variant="quiet" disabled={sending} onClick={send}>
            {sending ? "Sending…" : "Send it again"}
          </Button>
        </div>
      </div>
    );
  }

  if (content.device !== "phone") return null;
  const dismiss = () => {
    rememberNoteDismissed(attemptId);
    onDismiss();
  };
  return (
    <div role="group" aria-labelledby={titleId} className={NOTE}>
      <div className="flex items-start gap-2.5">
        <span className="mt-1">
          <StateMark state="waiting" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p id={titleId} className="text-ink font-semibold">
            {content.title}
          </p>
          <p className="text-ink-2">{content.line}</p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Hide this note"
          className="text-ink-2 hover:text-ink hover:bg-subtle -m-1 grid size-11 shrink-0 place-items-center rounded-md"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {content.needs && (
        <p className="text-ink-2 flex flex-wrap items-center gap-x-2 pl-[22px] text-[13px]">
          <span>{content.needs}</span>
          <button
            type="button"
            className={LINK}
            aria-expanded={howOpen}
            aria-controls={howId}
            onClick={() => setHowOpen((o) => !o)}
          >
            {howOpen ? "Hide steps" : "How to switch"}
          </button>
        </p>
      )}
      {howOpen && (
        <section
          id={howId}
          aria-label="How to switch"
          className="card flex flex-col gap-3 p-3 sm:p-4"
        >
          <SwitchStepsBody platform={platform} />
        </section>
      )}
      {/* HIG (design.md §9): on a phone, the main action full width, the other under it. */}
      <div className="flex flex-col gap-2 [&_button]:w-full [&>*]:w-full">
        {tryAgain}
        <Button type="button" variant="secondary" disabled={sending} onClick={send}>
          {sending ? "Sending…" : "Finish on my computer"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-danger">
          {errorText(error)}
        </p>
      )}
      <div className="border-honey-border/60 flex flex-col gap-2 border-t pt-3">
        {answered ? (
          <p role="status" className="text-ink-2 text-[13px] font-medium">
            Thanks, that helps.
          </p>
        ) : (
          <>
            <p className="text-ink-2 text-[13px] font-medium">What happened?</p>
            <WhatHappenedChips attemptId={attemptId} small onSaved={() => setAnswered(true)} />
          </>
        )}
      </div>
    </div>
  );
}
