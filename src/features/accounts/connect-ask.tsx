"use client";

import { useEffect, useId, useState, useTransition, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { platformLabel } from "@/lib/social/platforms";
import { connectAccount } from "./actions";
import {
  OWNER_NOTE_MAX,
  OWNER_REASON_LABEL,
  OWNER_REASONS,
  type OwnerReason,
} from "./connect-insight";
import { CAME_BACK_EVENT, rememberAsked, wasAsked, type CameBack } from "./connect-tap";
import { giveConnectReason } from "./connect-trace-actions";

// "What happened?" (owner's request, approved to build 8 Dec): when the owner comes back to
// Waggle from a connect's sign-in without finishing, one line in place where the connect started
// (setup's Connect step, Settings → Connected accounts), never a toast or a pop-up (design.md §4).
// Chips save the reason on the try; Try again starts the same connect; × hides it. At most once
// per try on this device.

export interface AskTarget {
  attemptId: string;
  platform: string;
}

type Stage = "ask" | "other" | "thanks" | "hidden";

const CHIP =
  "border-line-strong bg-surface text-ink hover:bg-subtle inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium disabled:opacity-60";

/** Try again as a form (setup's tiles and Settings' plain forms): the normal connect. */
function TryAgainForm({ platform, back }: { platform: string; back: string }) {
  return (
    <form action={connectAccount}>
      <input type="hidden" name="platform" value={platform} />
      <input type="hidden" name="back" value={back} />
      <TryAgainSubmit />
    </form>
  );
}

function TryAgainSubmit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="quiet" disabled={pending}>
      {pending ? "Opening…" : "Try again"}
    </Button>
  );
}

/**
 * `platform`: only come-backs for this platform (a Connect button); null for any (setup's list).
 * `initial`: a try the server already knows came back unanswered. `onTryAgain`: the Connect
 * button's own start; without it, Try again is a connect form coming back to `back`. `fallback`
 * shows while there's nothing to ask (the "Didn't finish?" tips). `paused`: the Connect button is
 * busy (its note or the new tab is open); the question waits.
 */
export function ConnectAsk({
  platform,
  label,
  initial,
  onTryAgain,
  back = "/settings/accounts",
  fallback = null,
  paused = false,
}: {
  platform: string | null;
  label?: string;
  initial: AskTarget | null;
  onTryAgain?: () => void;
  back?: string;
  fallback?: ReactNode;
  paused?: boolean;
}) {
  const [target, setTarget] = useState<AskTarget | null>(null);
  const [stage, setStage] = useState<Stage>("ask");
  const [note, setNote] = useState("");
  const [failed, setFailed] = useState(false);
  const [saving, startSaving] = useTransition();
  const questionId = useId();
  const noteId = useId();

  // The server's try, unless this device asked about it already.
  useEffect(() => {
    if (!initial || wasAsked(initial.attemptId)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads browser storage once
    setTarget((t) => t ?? initial);
  }, [initial]);

  // A come-back the page just recorded.
  useEffect(() => {
    const onCameBack = (e: Event) => {
      const d = (e as CustomEvent<CameBack>).detail;
      if (!d || (platform && d.platform !== platform) || wasAsked(d.attemptId)) return;
      setTarget({ attemptId: d.attemptId, platform: d.platform });
      setStage("ask");
      setNote("");
      setFailed(false);
    };
    window.addEventListener(CAME_BACK_EVENT, onCameBack);
    return () => window.removeEventListener(CAME_BACK_EVENT, onCameBack);
  }, [platform]);

  const showing = !!target && stage !== "hidden" && !paused;
  // Shown once: remembered as soon as it's on screen.
  useEffect(() => {
    if (showing && target) rememberAsked(target.attemptId);
  }, [showing, target]);

  if (!target || stage === "hidden") return <>{fallback}</>;
  if (paused) return null;

  const name = label ?? (target.platform === "twitter" ? "X" : platformLabel(target.platform));
  const send = (reason: OwnerReason, withNote: string | null) =>
    startSaving(async () => {
      setFailed(false);
      const r = await giveConnectReason({
        attemptId: target.attemptId,
        reason,
        note: withNote ?? undefined,
      }).catch(() => ({ ok: false }));
      if (r.ok) setStage("thanks");
      else setFailed(true);
    });

  const tryAgain = onTryAgain ? (
    <Button
      type="button"
      variant="quiet"
      onClick={() => {
        setStage("hidden");
        onTryAgain();
      }}
    >
      Try again
    </Button>
  ) : (
    <TryAgainForm platform={target.platform} back={back} />
  );

  return (
    <div
      role="group"
      aria-labelledby={questionId}
      className="border-honey-border bg-honey-tint flex basis-full flex-col gap-3 rounded-xl border p-3.5 text-sm"
    >
      {stage === "thanks" ? (
        <div className="flex flex-wrap items-center gap-2">
          <p id={questionId} role="status" className="text-ink min-w-0 flex-1 font-medium">
            Thanks, that helps.
          </p>
          {tryAgain}
        </div>
      ) : (
        <>
          <div className="flex items-start gap-2.5">
            <p id={questionId} className="text-ink min-w-0 flex-1 pt-2.5 font-medium">
              Didn&apos;t finish connecting {name}? What happened?
            </p>
            <button
              type="button"
              onClick={() => setStage("hidden")}
              aria-label="Hide this question"
              className="text-ink-2 hover:text-ink hover:bg-subtle -m-1 grid size-11 shrink-0 place-items-center rounded-md"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {OWNER_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                disabled={saving}
                aria-pressed={r === "other" ? stage === "other" : undefined}
                onClick={() => (r === "other" ? setStage("other") : send(r, null))}
                className={cn(CHIP, r === "other" && stage === "other" && "border-honey")}
              >
                {OWNER_REASON_LABEL[r]}
              </button>
            ))}
          </div>
          {stage === "other" && (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                send("other", note.trim() || null);
              }}
            >
              <label htmlFor={noteId} className="sr-only">
                What happened? (optional)
              </label>
              <input
                id={noteId}
                type="text"
                value={note}
                maxLength={OWNER_NOTE_MAX}
                onChange={(e) => setNote(e.target.value)}
                placeholder="What happened? (optional)"
                autoComplete="off"
                className="border-line-strong bg-surface min-h-11 min-w-0 flex-1 basis-56 rounded-md border px-3 text-sm"
              />
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? "Sending…" : "Send"}
              </Button>
            </form>
          )}
          {failed && (
            <p role="alert" className="text-danger">
              Couldn&apos;t save that. Please try again.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">{tryAgain}</div>
        </>
      )}
    </div>
  );
}
