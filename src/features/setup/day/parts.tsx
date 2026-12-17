"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "cn";
import { WORDS } from "./day";

// Your day with Waggle (board RDayWithWaggle, approved 17 Dec): the small pieces its screens share.
// Feedback stays in place, never a toast (design.md §5); 44px targets; light and dark.

export function Preview() {
  return (
    <span className="bg-honey-tint text-honey-text border-honey-border self-start rounded-full border px-2.5 py-0.5 text-[12px] font-bold tracking-wide">
      {WORDS.preview}
    </span>
  );
}

/** A screen's title; it takes the focus when the screen opens, so a screen reader says it. */
export function Title({ children, center = false }: { children: ReactNode; center?: boolean }) {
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
