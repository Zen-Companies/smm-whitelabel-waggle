"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { cn } from "cn";
import { WORDS } from "./day";

// Your day with Waggle (board RDayWithWaggle, approved 17 Dec): the small pieces its screens share.
// Feedback stays in place, never a toast (design.md §5); 44px targets; light and dark.

/** Whether the window is this wide; false until the page is live, like a phone. */
export function useMedia(query: string): boolean {
  const listen = useCallback(
    (changed: () => void) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", changed);
      return () => m.removeEventListener("change", changed);
    },
    [query],
  );
  return useSyncExternalStore(
    listen,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export function Preview() {
  return (
    <span className="bg-honey-tint text-honey-text border-honey-border self-start rounded-full border px-2.5 py-0.5 text-[12px] font-bold tracking-wide">
      {WORDS.preview}
    </span>
  );
}

/** A screen's title; it takes the focus when the screen opens, so a screen reader says it. */
export function Title({
  children,
  center = false,
  wide = false,
}: {
  children: ReactNode;
  center?: boolean;
  /** Larger on a computer (2a on the board). */
  wide?: boolean;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, []);
  return (
    <h1
      ref={ref}
      tabIndex={-1}
      className={cn(
        "font-display text-[26px] leading-tight font-semibold outline-none",
        center && "text-center",
        wide ? "sm:text-[32px]" : "lg:text-[28px]",
      )}
    >
      {children}
    </h1>
  );
}

/** A customer's words (right) or Waggle's (left, honey). Spans, so a line can be one button. */
export function Bubble({ from, children }: { from: "customer" | "waggle"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "block w-fit max-w-[85%] rounded-2xl px-3.5 py-2.5 text-left text-[15px] break-words whitespace-pre-wrap",
        from === "customer"
          ? "bg-subtle text-ink ml-auto rounded-br-md"
          : "border-honey-border bg-honey-tint text-ink mr-auto rounded-bl-md border",
      )}
    >
      {children}
    </span>
  );
}

/** A reply on its way (4a). */
export function WritingBars() {
  return (
    <span aria-hidden className="flex flex-col gap-1.5">
      <span className="bg-line block h-3 w-4/5 animate-pulse rounded-full motion-reduce:animate-none" />
      <span className="bg-line block h-3 w-1/2 animate-pulse rounded-full motion-reduce:animate-none" />
    </span>
  );
}

export function Hexagon({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("block h-[15px] w-[13px] shrink-0", className)}
      style={{ clipPath: "polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%)" }}
    />
  );
}

/** One thing Waggle found (a honey cell with a tick), or one still being written (a dashed cell). */
export function FoundMark({ found }: { found: boolean }) {
  return (
    <svg width="17" height="19" viewBox="0 0 17 19" aria-hidden className="shrink-0">
      {found ? (
        <>
          <path d="M8.5 0L17 4.75v9.5L8.5 19 0 14.25v-9.5z" fill="var(--honey)" />
          <path d="M4.8 9.6l2.6 2.6 4.9-5" fill="none" stroke="#17140F" strokeWidth="1.8" />
        </>
      ) : (
        <path
          d="M8.5 1L16 5.2v8.6L8.5 18 1 13.8V5.2z"
          fill="none"
          stroke="var(--line-strong)"
          strokeWidth="1.6"
          strokeDasharray="3 3"
        />
      )}
    </svg>
  );
}

/** What went wrong (red), or a nudge to tell a bit more (quiet). */
export function Note({ text, nudge = false }: { text: string | null; nudge?: boolean }) {
  if (!text) return null;
  return (
    <p
      role={nudge ? "status" : "alert"}
      className={cn("text-sm", nudge ? "text-ink-2" : "text-danger")}
    >
      {text}
    </p>
  );
}
