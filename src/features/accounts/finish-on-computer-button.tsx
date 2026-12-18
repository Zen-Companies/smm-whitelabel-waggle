"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { StateMark } from "@/components/app/state-mark";
import type { SendFinishLinkResult } from "./connect-finish-actions";
import { finishErrorText, finishSentText, type FinishPlatform } from "./connect-finish";
import { useFinishedElsewhere, type Done } from "./connect-rescue-note";

/**
 * "Do it on my computer" (board "Connect friction", approved 15 Dec): on a phone, in "Before you
 * connect", before any try. Emails the owner's own address the 9 Dec one-time link that finishes
 * this platform's connect on a computer. After sending, today's "Check your email on your
 * computer" words, in place (no toast, design.md §4); the phone looks every few seconds and says
 * "<Platform> is connected" once the computer has finished.
 */
export function FinishOnComputerButton({
  platform,
  label,
  buttonLabel,
  send,
}: {
  platform: FinishPlatform;
  label: string;
  buttonLabel: string;
  send: (platform: FinishPlatform) => Promise<SendFinishLinkResult>;
}) {
  const router = useRouter();
  const [sent, setSent] = useState<{ email: string } | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<"limit" | "failed" | null>(null);
  const [sending, startSending] = useTransition();
  const onDone = useCallback((d: Done) => setDone(d), []);

  useFinishedElsewhere(platform, !!sent && !done, onDone);
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => router.refresh(), 2_500);
    return () => window.clearTimeout(t);
  }, [done, router]);

  const go = () =>
    startSending(async () => {
      setError(null);
      const r = await send(platform).catch(() => null);
      if (r?.ok) setSent({ email: r.email });
      else setError(r && !r.ok ? r.error : "failed");
    });

  if (done) {
    return (
      <p role="status" className="text-ink flex items-center gap-2 text-sm font-semibold">
        <StateMark state="working" /> {label} is connected
      </p>
    );
  }
  if (sent) {
    const words = finishSentText(sent.email, label);
    return (
      <div role="status" className="flex flex-col gap-1 text-sm">
        <p className="text-ink font-semibold">{words.title}</p>
        <p className="text-ink-2">{words.body}</p>
        <div>
          <Button type="button" variant="quiet" disabled={sending} onClick={go}>
            {sending ? "Sending…" : "Send it again"}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        variant="quiet"
        className="min-h-11 w-full sm:w-auto"
        disabled={sending}
        aria-busy={sending}
        onClick={go}
      >
        {sending ? "Sending…" : buttonLabel}
      </Button>
      {error && (
        <p role="alert" className="text-danger text-sm">
          {finishErrorText(error)}
        </p>
      )}
    </div>
  );
}
