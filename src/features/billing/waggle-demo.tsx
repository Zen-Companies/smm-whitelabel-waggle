"use client";

import { Check } from "lucide-react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { BeeBody } from "@/components/app/bee";
import { cn } from "cn";
import {
  DEMO_EXAMPLE,
  DEMO_FRAMES,
  DEMO_MS,
  DEMO_REST_MS,
  demoAt,
  typedText,
  type DemoState,
} from "./waggle-demo-script";

// "Waggle in 10 seconds" (board "Card-first onboarding", 2 · approved 30 Nov): before the card,
// a 4-frame example of what Waggle does. It plays once by itself (about 10 s), then rests on the
// last frame and plays again softly while they stay. "Skip ›" on every frame and "Start my free
// month" on the last both open the start screen. EXAMPLE ONLY: pre-written words and numbers
// (waggle-demo-script.ts), no AI, nothing connected. Reduced motion: the 4 frames as a still strip.

const REDUCE = "(prefers-reduced-motion: reduce)";
const subscribeMotion = (cb: () => void) => {
  const m = window.matchMedia(REDUCE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
const TICK_MS = 100;

const HONEY_BTN =
  "bg-honey hover:bg-honey-hover text-ink min-h-12 w-full rounded-xl px-4 text-[15px] font-bold transition";

function Dm({ children }: { children: ReactNode }) {
  return (
    <span className="part-in border-line bg-surface max-w-[85%] self-start rounded-[14px] rounded-bl-[4px] border px-3 py-2 text-[14px]">
      {children}
    </span>
  );
}

function Reply({ children }: { children: ReactNode }) {
  return (
    <span className="part-in bg-ink text-surface max-w-[85%] self-end rounded-[14px] rounded-br-[4px] px-3 py-2 text-[14px]">
      {children}
    </span>
  );
}

/** One frame's inside, as it stands at `s` (the still strip passes each frame's end state). */
function FrameBody({ frame, s }: { frame: DemoState["frame"]; s: DemoState }) {
  if (frame === 0) {
    return (
      <>
        <Dm>📷 {DEMO_EXAMPLE.incoming[0]}</Dm>
        {s.incoming > 1 && <Dm>💬 {DEMO_EXAMPLE.incoming[1]}</Dm>}
        <span className="text-ink-3 mt-auto text-center text-[12px]">
          Instagram · Facebook · TikTok · Google
        </span>
      </>
    );
  }
  if (frame === 1) {
    const typed = typedText(DEMO_EXAMPLE.reply, s.typed);
    return (
      <>
        <Dm>📷 {DEMO_EXAMPLE.incoming[0]}</Dm>
        <Reply>
          {typed}
          {s.typed < 1 && (
            <span
              aria-hidden
              className="bg-honey ml-0.5 inline-block h-[1em] w-[2px] align-middle"
            />
          )}
        </Reply>
        <span className="text-ink-2 mt-auto text-center text-[13px]">{DEMO_EXAMPLE.replyNote}</span>
      </>
    );
  }
  if (frame === 2) {
    return (
      <>
        <Reply>{DEMO_EXAMPLE.reply}</Reply>
        {s.send === "send" ? (
          <span className="bg-honey text-ink self-end rounded-lg px-3 py-1.5 text-[13px] font-bold">
            ✓ Send
          </span>
        ) : (
          <span className="text-success inline-flex items-center gap-1 self-end text-[12.5px] font-semibold">
            <Check className="size-3.5" aria-hidden /> {DEMO_EXAMPLE.sentTo}
          </span>
        )}
        {s.send === "answered" && <Dm>💬 {DEMO_EXAMPLE.customerBack}</Dm>}
      </>
    );
  }
  return (
    <>
      {s.week && (
        <ul className="part-in grid grid-cols-2 gap-2">
          {DEMO_EXAMPLE.week.map((t) => (
            <li key={t.label} className="bg-subtle flex flex-col rounded-xl px-3 py-2">
              <b className="font-display text-[22px] leading-tight font-semibold">{t.value}</b>
              <span className="text-ink-2 text-[12.5px]">{t.label}</span>
            </li>
          ))}
        </ul>
      )}
      <span className="text-ink-2 text-center text-[13px]">{DEMO_EXAMPLE.weekNote}</span>
    </>
  );
}

/** The end state of each frame, for the still strip. */
const STILL: DemoState = { frame: 3, incoming: 2, typed: 1, send: "answered", week: true };

export function WaggleDemo({
  startLabel,
  onDone,
}: {
  /** "Start my free month". */
  startLabel: string;
  /** Skip › or Start my free month: the start screen. */
  onDone: () => void;
}) {
  const reduced = useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(REDUCE).matches,
    () => false,
  );
  const [ms, setMs] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const started = Date.now();
    const id = setInterval(() => setMs(Date.now() - started), TICK_MS);
    return () => clearInterval(id);
  }, [reduced]);
  const s = demoAt(ms);
  const looped = ms >= DEMO_MS + DEMO_REST_MS;

  const skip = (
    <button
      type="button"
      onClick={onDone}
      className="text-ink-2 hover:text-ink min-h-10 px-1 text-[13.5px] font-semibold"
    >
      Skip ›
    </button>
  );

  if (reduced) {
    return (
      <section aria-labelledby="demo-title" className="card flex flex-col gap-4 px-5 py-6">
        <div className="flex items-center justify-between gap-3">
          <h1 id="demo-title" className="font-display m-0 text-[22px] leading-tight font-semibold">
            Waggle in 10 seconds
          </h1>
          {skip}
        </div>
        <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {DEMO_FRAMES.map((f, i) => (
            <li key={f.title} className="border-line flex flex-col gap-2 rounded-2xl border p-3">
              <b className="text-[14px] font-semibold">
                {i + 1}. {f.title}
              </b>
              <FrameBody frame={i as DemoState["frame"]} s={STILL} />
            </li>
          ))}
        </ol>
        <p className="text-ink-3 m-0 text-center text-[12px]">
          An example. Nothing is connected yet.
        </p>
        <button type="button" onClick={onDone} className={HONEY_BTN}>
          {startLabel}
        </button>
      </section>
    );
  }

  const frame = DEMO_FRAMES[s.frame];
  return (
    <section
      aria-labelledby="demo-title"
      aria-roledescription="example"
      className="card flex min-h-[460px] flex-col gap-3 px-5 py-6"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5" aria-hidden>
          {DEMO_FRAMES.map((f, i) => (
            <span
              key={f.title}
              className={cn(
                "h-[6px] rounded-full transition-all duration-300",
                i === s.frame
                  ? "bg-honey w-[18px]"
                  : i < s.frame
                    ? "bg-honey w-[6px]"
                    : "bg-line w-[6px]",
              )}
            />
          ))}
        </span>
        {skip}
      </div>
      <span className="text-honey-text text-[12px] font-bold tracking-[0.1em] uppercase">
        Waggle in 10 seconds
      </span>
      {/* Each frame glides in (part-in, 220 ms); the whole page goes on by itself. */}
      <div
        key={`${s.frame}-${looped ? "again" : "once"}`}
        className="part-in flex flex-1 flex-col gap-2.5"
      >
        <h1 id="demo-title" className="font-display m-0 text-[22px] leading-tight font-semibold">
          {frame.title}
        </h1>
        {s.frame === 3 && (
          <span aria-hidden className="bee-bob self-center">
            <svg width="40" height="27" viewBox="0 0 24 16">
              <BeeBody />
            </svg>
          </span>
        )}
        <div className="flex flex-1 flex-col gap-2" aria-live="off">
          <FrameBody frame={s.frame} s={s} />
        </div>
      </div>
      {s.frame === 3 ? (
        <button type="button" onClick={onDone} className={cn(HONEY_BTN, "part-in")}>
          {startLabel}
        </button>
      ) : (
        <p className="text-ink-3 m-0 text-center text-[12px]">
          An example. Nothing is connected yet.
        </p>
      )}
    </section>
  );
}
