"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

// "Say it" (board, 2 and 2a; approved 17 Dec): the browser's own speech recognition writes what the
// owner says into the box, for them to correct and Add. No sound reaches our server, and nothing is
// recorded by us. (The browser's maker may do the listening on its own servers: Chrome does.)

interface Heard {
  0: { transcript: string };
}
export interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<Heard> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type Maker = new () => Recognition;

function maker(): Maker | null {
  const w = window as unknown as { SpeechRecognition?: Maker; webkitSpeechRecognition?: Maker };
  return window.isSecureContext ? (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) : null;
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Pure: what's been heard so far as one text. Chrome on Android gives each piece again, longer
 * ("no", "no wedding", "no wedding cakes"): a piece the next one starts with is dropped.
 */
export function joinHeard(pieces: readonly string[]): string {
  const said = pieces.map(flat).filter(Boolean);
  return said.filter((s, i) => !said[i + 1]?.toLowerCase().startsWith(s.toLowerCase())).join(" ");
}

export type SpeechProblem = "blocked" | "nothing" | "broken";

/** Pure: what went wrong, or null when it isn't something to tell the owner. */
export function speechProblem(error: string, heard: boolean): SpeechProblem | null {
  if (error === "aborted") return null;
  if (error === "not-allowed" || error === "service-not-allowed") return "blocked";
  if (error === "no-speech") return heard ? null : "nothing";
  return "broken";
}

/**
 * One time listening, from start to end. `before`: what's in the box already; what's heard goes
 * after it. `stop` lets the last words arrive; after `cancel` nothing more does.
 */
export function listen(
  r: Recognition,
  opts: {
    lang: string;
    before: string;
    onText: (text: string) => void;
    onEnd: (problem: SpeechProblem | null) => void;
  },
): { stop: () => void; cancel: () => void } {
  let heard = "";
  let problem: SpeechProblem | null = null;
  let quiet = false; // They stopped it, or we know why it ended.
  r.lang = opts.lang;
  r.continuous = true;
  r.interimResults = true;
  r.onresult = (e) => {
    heard = joinHeard(Array.from(e.results, (x) => x[0].transcript));
    if (heard) opts.onText([opts.before.trimEnd(), heard].filter(Boolean).join(" "));
  };
  r.onerror = (e) => {
    quiet = true;
    problem = speechProblem(e.error, !!heard);
  };
  // It can also give up by itself without a word about it.
  r.onend = () => opts.onEnd(problem ?? (heard || quiet ? null : "nothing"));
  r.start();
  return {
    stop: () => {
      quiet = true;
      r.stop();
    },
    cancel: () => {
      r.onresult = r.onerror = r.onend = null;
      try {
        r.abort();
      } catch {
        // It had stopped already.
      }
    },
  };
}

export interface Speech {
  /** False on the server, where the browser can't do it, and inside other apps' browsers. */
  supported: boolean;
  listening: boolean;
  problem: SpeechProblem | null;
  /** `before`: what's in the box already. */
  start: (before: string) => void;
  stop: () => void;
  /** Stops at once and hears nothing more: they're typing, adding or leaving. */
  cancel: () => void;
}

/** `allowed`: false inside another app's browser, where the microphone never works. */
export function useSpeech(allowed: boolean, onText: (text: string) => void): Speech {
  const supported = useSyncExternalStore(
    () => () => undefined,
    () => allowed && maker() !== null,
    () => false,
  );
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<SpeechProblem | null>(null);
  const now = useRef<ReturnType<typeof listen> | null>(null);
  const say = useRef(onText);
  useEffect(() => {
    say.current = onText;
  }, [onText]);

  const cancel = useCallback(() => {
    now.current?.cancel();
    now.current = null;
    setListening(false);
  }, []);

  const start = useCallback((before: string) => {
    const Make = maker();
    if (!Make || now.current) return;
    setProblem(null);
    try {
      now.current = listen(new Make(), {
        lang: navigator.language || "en-US",
        before,
        onText: (text) => say.current(text),
        onEnd: (why) => {
          now.current = null;
          setListening(false);
          setProblem(why);
        },
      });
      setListening(true);
    } catch {
      setProblem("broken");
    }
  }, []);

  const stop = useCallback(() => now.current?.stop(), []);

  // Leaving the screen, the tab or the page: the microphone goes off.
  useEffect(() => {
    const hide = () => {
      if (document.visibilityState === "hidden") cancel();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", cancel);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", cancel);
      now.current?.cancel();
      now.current = null;
    };
  }, [cancel]);

  return { supported, listening, problem, start, stop, cancel };
}
