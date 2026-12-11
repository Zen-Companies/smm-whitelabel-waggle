"use client";

import { Play, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { FOUNDER_HELLO, FOUNDER_HELLO_UNDO_MS, founderHelloCookieStrings } from "./founder-hello";

// A hello from Jason (owner, 11 Dec), at the top of Connect. A small card: his first frame, one
// line, and Watch. Tapping plays the video right there, with sound, controls and captions, and
// Connect stays just below it. ✕ hides it for good (Undo in its place for a few seconds, no confirm,
// no toast); watching to the end hides it from the next visit on. Nothing plays on its own.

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

  // Play inside the tap itself: iPhones only start a video with sound from the tap.
  function watch() {
    setState("playing");
    void video.current?.play().catch(() => undefined);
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
  return (
    <section
      aria-labelledby="founder-hello-title"
      className="card relative flex flex-col gap-3 p-4 pr-12"
    >
      <button
        type="button"
        aria-label="Hide this video"
        title="Hide this video"
        className="text-ink-3 hover:bg-subtle hover:text-ink absolute top-1 right-1 inline-flex size-11 items-center justify-center rounded-xl"
        onClick={hide}
      >
        <X className="size-4" aria-hidden />
      </button>
      <div className="flex items-center gap-4">
        {!playing && (
          <button
            type="button"
            onClick={watch}
            aria-label={`Play Jason's hello, ${FOUNDER_HELLO.length}`}
            className="group bg-subtle relative aspect-[9/16] w-[72px] shrink-0 overflow-hidden rounded-xl"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a small still served as is */}
            <img
              src={FOUNDER_HELLO.poster}
              alt=""
              className="size-full object-cover"
              width={72}
              height={128}
            />
            <span
              aria-hidden
              className="absolute top-1/2 left-1/2 inline-flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/65 text-white group-hover:bg-black/80"
            >
              <Play className="size-4 translate-x-[1px]" />
            </span>
            <span className="absolute right-1 bottom-1 rounded bg-black/65 px-1 text-[11px] font-semibold text-white">
              {FOUNDER_HELLO.length}
            </span>
          </button>
        )}
        <div className="flex min-w-[180px] flex-1 flex-col gap-1">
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
              <Play className="size-4" aria-hidden />
              Watch
            </button>
          )}
        </div>
      </div>
      <video
        ref={video}
        src={FOUNDER_HELLO.src}
        poster={FOUNDER_HELLO.poster}
        preload="none"
        controls
        playsInline
        hidden={!playing}
        onEnded={() => {
          document.cookie = cookie.hide;
        }}
        className="mx-auto aspect-[9/16] max-h-[70vh] w-full max-w-[360px] rounded-xl bg-black object-contain"
      >
        <track kind="captions" src={FOUNDER_HELLO.captions} srcLang="en" label="English" default />
      </video>
    </section>
  );
}
