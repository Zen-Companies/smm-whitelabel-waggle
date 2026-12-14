"use client";

import { useEffect, useState } from "react";
import { Brand } from "@/components/app/brand";
import { StateMark } from "@/components/app/state-mark";
import { buttonVariants } from "@/components/ui/button";
import {
  chromeIntentUrl,
  detectInApp,
  leaveSteps,
  safariSwitchUrl,
  StepRow,
  type InAppHit,
} from "@/features/auth";
import { switchTarget } from "./connect-back";

// Board "Back from Instagram on a phone" (approved 14 Dec), screens 2 and 4: the return page,
// signed out. In an app's browser it opens this same address in Safari (iOS 17+) or Chrome
// (Android) once, by itself; still here after 1.5 s, "Back to Waggle" tries again (a tap may
// switch where the automatic try couldn't) and then uses the one-time sign-in to carry on here
// (decision 1). Feedback in place, never a toast (design.md §4).

const SWITCH_WAIT_MS = 1500;
const TAP_WAIT_MS = 1200;
const TRIED_KEY = "waggle.connectback.tried";

function isStandalone(): boolean {
  try {
    const nav = navigator as Navigator & { standalone?: boolean };
    return nav.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
  } catch {
    return false;
  }
}

/** True the first time in this browser session; false after, or without session storage. */
function claimOnce(): boolean {
  try {
    if (window.sessionStorage.getItem(TRIED_KEY)) return false;
    window.sessionStorage.setItem(TRIED_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

/** The address that hands this page to Safari or Chrome, or null where nothing can. */
function switchUrlFor(hit: InAppHit | null, ua: string): string | null {
  if (!hit) return null;
  const target = switchTarget(window.location.href);
  if (!target) return null;
  if (hit.device === "android") return hit.app ? chromeIntentUrl(target) : null;
  if (hit.device === "ios") return safariSwitchUrl(target, ua);
  return null;
}

export function ConnectBackView({
  label,
  ok,
  message,
  next,
}: {
  /** "Instagram", "Facebook", "TikTok". */
  label: string;
  /** The platform said yes. */
  ok: boolean;
  /** Zernio's explanation when it didn't (not customer text). */
  message: string | null;
  /** Where Back to Waggle goes after trying the switch: the one-time sign-in, or the return. */
  next: string;
}) {
  const [hit, setHit] = useState<InAppHit | null>(null);
  const [switchUrl, setSwitchUrl] = useState<string | null>(null);
  const [trying, setTrying] = useState(false);
  const [steps, setSteps] = useState(false);
  const [going, setGoing] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    const found = detectInApp(ua, { standalone: isStandalone() });
    const url = switchUrlFor(found, ua);
    // Reading the browser once on mount (no server value for it).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHit(found);
    setSwitchUrl(url);
    if (!ok || !url || !claimOnce()) return;
    setTrying(true);
    window.location.href = url;
    const t = window.setTimeout(() => setTrying(false), SWITCH_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [ok]);

  const back = () => {
    setGoing(true);
    if (!switchUrl) {
      window.location.href = next;
      return;
    }
    window.location.href = switchUrl;
    window.setTimeout(() => {
      // Still here: the phone didn't switch, so carry on in this browser.
      if (document.visibilityState === "visible") window.location.href = next;
      else setGoing(false);
    }, TAP_WAIT_MS);
  };

  const how = hit ? leaveSteps(hit.device) : null;

  return (
    <div className="card flex w-full max-w-[480px] flex-col items-start gap-4 p-7">
      <Brand />
      {ok ? (
        <h1 className="font-display flex items-center gap-2 text-2xl font-semibold">
          <StateMark state="working" size={18} /> {label} is connected
        </h1>
      ) : (
        <h1 className="font-display flex items-center gap-2 text-2xl font-semibold">
          <StateMark state="needs" size={18} /> {label} didn&apos;t connect
        </h1>
      )}
      {trying && how ? (
        <p role="status" className="text-ink-2">
          Opening Waggle in {how.browser}…
        </p>
      ) : (
        <>
          <p className="text-ink-2">
            {ok
              ? "Go back to Waggle to see what it found."
              : (message ?? "The sign-in didn't finish. Try again.")}
          </p>
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap">
            <button
              type="button"
              onClick={back}
              disabled={going}
              aria-busy={going}
              className={buttonVariants({ variant: "primary" })}
            >
              {ok ? "Back to Waggle" : "Try again"}
            </button>
            {how && (
              <button
                type="button"
                onClick={() => setSteps((v) => !v)}
                aria-expanded={steps}
                className={buttonVariants({ variant: "quiet" })}
              >
                Open in {how.browser} myself
              </button>
            )}
          </div>
          {steps && how && (
            <StepRow steps={how.steps} label={`How to open Waggle in ${how.browser}`} />
          )}
        </>
      )}
    </div>
  );
}
