"use client";

import { Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { FOUNDER_HELLO, FOUNDER_HELLO_UNDO_MS, founderHelloCookieStrings } from "./founder-hello";

// A hello from Jason (owner, 11 Dec), at the top of Connect. His video plays on its own, small and
// without sound, with captions (owner, 11 Dec: autoplay with sound off). Tapping it starts it over
// from the top with sound, controls and a bigger frame; Connect stays just below. ✕ hides it for good
// (Undo in its place for a few seconds, no confirm, no toast); watching to the end with sound hides
// it from the next visit on. With Reduce motion on, it waits on its first frame instead.

type State = "card" | "playing" | "undo" | "gone";

export function FounderHelloCard() {
  const [state, setState] = useState<State>("card");
  const video = useRef<HTMLVideoElement>(null);
  const cookie = founderHelloCookieStrings();

  useEffect(() => {
    if (state !== "undo") return;
    const timer = setTimeout(() => setState("gone"), FOUNDER_HELLO_UNDO_MS);
    return () => clearTimeout(timer);
  }, [state]);

  // Muted autoplay of the small preview (browsers allow it only muted, and playsInline on iPhones).
  useEffect(() => {
    const v = video.current;
    if (state !== "card" || !v) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    v.muted = true;
    v.loop = true;
    void v.play().catch(() => undefined);
  }, [state]);

  // Sound on inside the tap itself: iPhones only allow sound from a tap.
  function watch() {
    const v = video.current;
    setState("playing");
    if (!v) return;
    v.loop = false;
    v.muted = false;
    v.currentTime = 0;
    void v.play().catch(() => undefined);
  }

  function hide() {
    video.current?.pause();
    document.cookie = cookie.hide;
    setState("undo");
  }

  if (state === "gone") return null;
  if (state === "undo") {
    return (
      <p className="bg-honey-tint flex min-h-11 items-center gap-2 rounded-md py-1 pr-1 pl-3 text-[14px]">
        <span role="status" className="text-ink-2 min-w-0 flex-1">
          Video hidden.
        </span>
        <button
          type="button"
          className="action-link min-h-11 px-3"
          onClick={() => {
            document.cookie = cookie.show;
            setState("card");
          }}
        >
          Undo
        </button>
      </p>
    );
  }

  const playing = state === "playing";
  // One video element that never moves in the tree, so the tap's play() with sound reaches the
  // same element (moving it would remount it). Playing, its frame wraps below the text, full width.
  return (
    <section
      aria-labelledby="founder-hello-title"
      className="card relative flex flex-col gap-3 p-4 pr-12"
    >
      <button
        type="button"
        aria-label="Hide this video"
        title="Hide this video"
        className="text-ink-3 hover:bg-subtle hover:text-ink absolute top-1 right-1 z-10 inline-flex size-11 items-center justify-center rounded-xl"
        onClick={hide}
      >
        <X className="size-4" aria-hidden />
      </button>
      <div className="flex flex-wrap items-center gap-4">
        <div
          className={
            playing
              ? "order-last w-full"
              : "group bg-subtle relative aspect-[9/16] w-[112px] shrink-0 overflow-hidden rounded-xl"
          }
        >
          <video
            ref={video}
            src={FOUNDER_HELLO.src}
            poster={FOUNDER_HELLO.poster}
            preload="metadata"
            muted
            playsInline
            controls={playing}
            onEnded={() => {
              if (playing) document.cookie = cookie.hide;
            }}
            className={
              playing
                ? "mx-auto block aspect-[9/16] max-h-[70vh] w-full max-w-[360px] rounded-xl bg-black object-contain"
                : "block size-full object-cover"
            }
          >
            <track
              kind="captions"
              src={FOUNDER_HELLO.captions}
              srcLang="en"
              label="English"
              default
            />
          </video>
          {!playing && (
            <button
              type="button"
              onClick={watch}
              aria-label={`Play Jason's hello with sound, ${FOUNDER_HELLO.length}`}
              className="absolute inset-0 flex items-end p-1"
            >
              <span
                aria-hidden
                className="inline-flex w-full items-center justify-center gap-1 rounded-md bg-black/65 px-1 py-0.5 text-[11px] font-semibold text-white group-hover:bg-black/80"
              >
                <VolumeX className="size-3.5" />
                Tap for sound
              </span>
            </button>
          )}
        </div>
        <div className="flex min-w-[140px] flex-1 flex-col gap-1">
          <h2 id="founder-hello-title" className="font-display text-[17px] font-semibold">
            A hello from Jason, our founder
          </h2>
          <p className="text-ink-2 m-0 text-[14px]">
            {playing
              ? "Connect your first account right below when you're ready."
              : "Why he built Waggle, in about 30 seconds."}
          </p>
          {!playing && (
            <button
              type="button"
              onClick={watch}
              className="action-link inline-flex min-h-11 w-fit items-center gap-1.5"
            >
              <Volume2 className="size-4" aria-hidden />
              Watch with sound
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
