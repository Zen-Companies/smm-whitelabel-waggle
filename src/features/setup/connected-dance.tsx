"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { BeeLoading } from "@/components/app/bee";
import { danceLines } from "./dms-path";
import { leaveOnboarding } from "./exit-actions";
import { ExitLink } from "./exit-link";
import { RefreshEvery } from "./refresh-every";
import { PRIMARY } from "./setup-frame";

// Combined onboarding, part 2 (approved 5 Dec): Walter's 10, the waggle dance after connecting the
// next account. "Connecting <Platform>" until the account is really in (the page looks again every
// few seconds), then "Reading its last 30 days" and "Getting Today ready", then Open Today. The
// read itself goes on in the background; Today shows what it finds. Reduced motion: a still bee.

const LINE_MS = 1300;

export function ConnectedDance({ label, connected }: { label: string; connected: boolean }) {
  const lines = danceLines(label);
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!connected) return;
    const id = window.setInterval(() => setStep((s) => Math.min(s + 1, lines.length)), LINE_MS);
    return () => window.clearInterval(id);
  }, [connected, lines.length]);
  const at = connected ? Math.max(1, step) : 0;
  const done = connected && step >= lines.length;
  // Owner, 7 Dec: once it's ready, on to Today by itself (no tap needed). Open Today shows only if
  // that hasn't happened a few seconds later.
  // A real way out (onboarding P5, 11 Dec): the same form as Go to my home, sent by itself.
  const exit = useRef<HTMLFormElement>(null);
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    if (!done) return;
    const go = window.setTimeout(() => exit.current?.requestSubmit(), 700);
    const late = window.setTimeout(() => setStalled(true), 4_000);
    return () => {
      window.clearTimeout(go);
      window.clearTimeout(late);
    };
  }, [done]);
  const pct = connected ? Math.min(100, Math.round(((at + (done ? 1 : 0)) / 3) * 100)) : 15;
  return (
    <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col items-center justify-center gap-4 py-10 text-center">
      {!connected && (
        <RefreshEvery
          ms={2_500}
          slowAfterMs={60_000}
          slow={
            <p className="text-ink-2 text-[13.5px]">
              Still connecting. It shows on Today once it&apos;s in.{" "}
              <ExitLink how="go_home" to="/today" className="link-inline">
                Open Today
              </ExitLink>
            </p>
          }
        />
      )}
      <BeeLoading />
      <p className="font-display text-[22px] leading-tight font-semibold">
        Waggle<span className="text-honey">.</span>
      </p>
      <p key={at} role="status" aria-live="polite" className="part-in text-ink-2 text-[15px]">
        {lines[Math.min(at, lines.length - 1)]}
      </p>
      <span
        className="bg-line block h-1.5 w-[180px] overflow-hidden rounded-full"
        role="progressbar"
        aria-label="How far it is"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span
          className="bg-honey block h-full transition-[width] duration-500 ease-out"
          style={{ width: `${pct}%` }}
        />
      </span>
      <form ref={exit} action={leaveOnboarding}>
        <input type="hidden" name="how" value="go_home" />
        <input type="hidden" name="to" value="/today" />
        <button
          type="submit"
          className={cn(PRIMARY, "mt-2 transition-opacity", !stalled && "invisible")}
          aria-hidden={!stalled}
          tabIndex={stalled ? 0 : -1}
        >
          Open Today
        </button>
      </form>
    </div>
  );
}
