"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isPhoneAgent } from "@/lib/social/connect-hints";
import { platformLabel } from "@/lib/social/platforms";
import { connectAccount } from "./actions";
import { isFinishPlatform } from "./connect-finish";
import { PhoneUnfinishedNote } from "./connect-rescue-note";
import { CAME_BACK_EVENT, rememberAsked, wasAsked, type CameBack } from "./connect-tap";
import { WhatHappenedChips } from "./connect-what-happened";

// "What happened?" (owner's request, approved to build 8 Dec): when the owner comes back to
// Waggle from a connect's sign-in without finishing, one line in place where the connect started
// (setup's Connect step, Settings → Connected accounts), never a toast or a pop-up (design.md §4).
// Chips save the reason on the try; Try again starts the same connect; × hides it. At most once
// per try on this device. On a phone, for Instagram, Facebook and TikTok (9 Dec), the question is
// part of the one "Didn't finish?" note (connect-rescue-note.tsx), its chips smaller underneath.

export interface AskTarget {
  attemptId: string;
  platform: string;
}

type Stage = "ask" | "thanks" | "hidden";

/** Try again as a form (setup's tiles and Settings' plain forms): the normal connect. */
function TryAgainForm({
  platform,
  back,
  primary = false,
}: {
  platform: string;
  back: string;
  primary?: boolean;
}) {
  return (
    <form action={connectAccount}>
      <input type="hidden" name="platform" value={platform} />
      <input type="hidden" name="back" value={back} />
      <TryAgainSubmit primary={primary} />
    </form>
  );
}

function TryAgainSubmit({ primary }: { primary: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={primary ? "primary" : "quiet"} disabled={pending}>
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
  // Known after mounting (the user agent is the browser's): null until then, so a phone never
  // flashes the computer's box first.
  const [phone, setPhone] = useState<boolean | null>(null);
  const questionId = useId();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the user agent once
    setPhone(isPhoneAgent(navigator.userAgent));
  }, []);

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
  if (paused || phone === null) return null;

  const name = label ?? (target.platform === "twitter" ? "X" : platformLabel(target.platform));

  // On a phone (9 Dec): one note with the phone reason, Try again, Finish on my computer and the
  // chips underneath, instead of this box and the "Didn't finish?" note.
  if (phone && isFinishPlatform(target.platform)) {
    return (
      <PhoneUnfinishedNote
        platform={target.platform}
        label={name}
        attemptId={target.attemptId}
        onDismiss={() => setStage("hidden")}
        tryAgain={
          onTryAgain ? (
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                setStage("hidden");
                onTryAgain();
              }}
            >
              Try again
            </Button>
          ) : (
            <TryAgainForm platform={target.platform} back={back} primary />
          )
        }
      />
    );
  }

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
          <WhatHappenedChips attemptId={target.attemptId} onSaved={() => setStage("thanks")} />
          <div className="flex flex-wrap items-center gap-2">{tryAgain}</div>
        </>
      )}
    </div>
  );
}
