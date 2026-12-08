"use client";

import { X } from "lucide-react";
import { useEffect, useEffectEvent, useRef } from "react";
import { cn } from "cn";

// The app's pop-up frame (design.md §9.7, HIG): a bottom sheet with a grab handle on a phone, a
// centred box with × on a computer. Esc and the backdrop close it when `closable`. Moved here from
// billing (7 Dec) so sign-up's "You already have a login" uses the same one.

/** The frame every plan pop-up uses. Esc, × and the backdrop close it when `closable`. */
export function Sheet({
  labelledBy,
  onClose,
  closable = true,
  wide = false,
  children,
}: {
  labelledBy: string;
  onClose: () => void;
  closable?: boolean;
  /** 480px on a computer instead of 400 (a footer row with three actions, 7 Dec). */
  wide?: boolean;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const onEscape = useEffectEvent(() => {
    if (closable) onClose();
  });
  useEffect(() => {
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onEscape();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <div
        aria-hidden
        className="bg-ink/30 fixed inset-0 z-[80]"
        onClick={closable ? onClose : undefined}
      />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        className={cn(
          "bg-surface border-line text-ink fixed inset-x-0 bottom-0 z-[90] flex max-h-[92dvh] flex-col overflow-y-auto rounded-t-[24px] border px-[18px] pt-3 pb-[max(18px,env(safe-area-inset-bottom))] shadow-[0_12px_32px_rgba(23,20,15,0.14)] outline-none sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[calc(100%-32px)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[20px] sm:p-5",
          wide ? "sm:max-w-[480px]" : "sm:max-w-[400px]",
        )}
      >
        <span
          aria-hidden
          className="bg-line-strong mx-auto mb-3 h-[5px] w-10 rounded-full sm:hidden"
        />
        {closable && (
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            // HIG: a 44px tap area on every screen (the visible circle stays 30px).
            className="text-ink-2 hover:text-ink absolute top-1 right-1.5 grid size-11 place-items-center rounded-full sm:top-1.5 sm:right-2"
          >
            <span className="bg-subtle grid size-[30px] place-items-center rounded-full">
              <X className="size-4" aria-hidden />
            </span>
          </button>
        )}
        {children}
      </div>
    </>
  );
}
