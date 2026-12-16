"use client";

import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "cn";

export interface MenuOption<T extends string | number> {
  value: T;
  label: string;
}

// HIG (design.md §9.2): rows are 44px tall, a comfortable touch target (7 Dec; was 36).
const ITEM_HEIGHT = 44;
const MAX_LIST = 264;

/**
 * Pure (TestFi, 16 Dec: the phone picker lists every country): the first option whose label starts
 * with what was typed, or -1. Type-to-find, like the browser's own dropdown.
 */
export function findByTyping(labels: readonly string[], typed: string): number {
  // Accents don't count ("turk" finds Türkiye, "cote" Côte d’Ivoire).
  const plain = (v: string) =>
    v
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
  const t = plain(typed);
  if (!t) return -1;
  return labels.findIndex((l) => plain(l).startsWith(t));
}

/**
 * Waggle's own dropdown (1 Dec), in place of the browser's: the field look, and a list in the
 * card style (surface, hairline, soft shadow) with the picked one in honey and a check. The list
 * sits on the page itself, so a scrolling or clipped pop-up never cuts it off; it opens below, or
 * above when there's no room. Keyboard: arrows, Home/End, Enter or Space picks, Escape closes
 * (only the list, not the window under it), Tab moves on, letters jump to the first match.
 */
export function MenuSelect<T extends string | number>({
  value,
  options,
  onChange,
  label,
  className,
  display,
  listWidth,
}: {
  value: T;
  options: readonly MenuOption<T>[];
  onChange: (value: T) => void;
  /** Said to screen readers (the field has no visible label of its own). */
  label: string;
  className?: string;
  /** What the closed field shows for the picked option (default: its label). */
  display?: (option: MenuOption<T>) => React.ReactNode;
  /** The open list's minimum width, when it needs more room than the field (e.g. country names). */
  listWidth?: number;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const typed = useRef({ text: "", at: 0 });
  const [place, setPlace] = useState<{ left: number; top: number; width: number; up: boolean }>();
  const picked = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );

  const show = () => {
    setActive(picked);
    setOpen(true);
  };
  const choose = (i: number) => {
    const o = options[i];
    if (o) onChange(o.value);
    setOpen(false);
    button.current?.focus();
  };

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    const height = Math.min(MAX_LIST, options.length * ITEM_HEIGHT + 8);
    const up = window.innerHeight - r.bottom < height + 12 && r.top > window.innerHeight - r.bottom;
    setPlace({ left: r.left, top: up ? r.top - 4 : r.bottom + 4, width: r.width, up });
  }, [open, options.length]);

  useEffect(() => {
    // Opens on the picked one, then follows the arrow keys (only the list scrolls).
    const box = list.current;
    const item = box?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    if (!box || !item) return;
    if (item.offsetTop < box.scrollTop) box.scrollTop = item.offsetTop - 4;
    else if (item.offsetTop + item.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = item.offsetTop + item.offsetHeight - box.clientHeight + 4;
  }, [place, active]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !list.current?.contains(t)) setOpen(false);
    };
    // The page moving under it: close rather than float in the wrong place.
    const moved = (e: Event) => {
      if (!list.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    window.addEventListener("scroll", moved, true);
    window.addEventListener("resize", moved);
    return () => {
      document.removeEventListener("mousedown", away);
      window.removeEventListener("scroll", moved, true);
      window.removeEventListener("resize", moved);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => {
          const last = options.length - 1;
          const move = (to: number) => {
            e.preventDefault();
            if (!open) return show();
            setActive(Math.min(last, Math.max(0, to)));
          };
          if (e.key === "ArrowDown") move(active + 1);
          else if (e.key === "ArrowUp") move(active - 1);
          else if (e.key === "Home" && open) move(0);
          else if (e.key === "End" && open) move(last);
          else if ((e.key === "Enter" || e.key === " ") && open) {
            e.preventDefault();
            choose(active);
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          } else if (e.key === "Tab") setOpen(false);
          else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            // Letters typed within a second add up ("tu" → Turkey); then it starts over.
            const now = Date.now();
            const text = (now - typed.current.at < 1000 ? typed.current.text : "") + e.key;
            typed.current = { text, at: now };
            const i = findByTyping(
              options.map((o) => o.label),
              text,
            );
            if (i < 0) return;
            e.preventDefault();
            if (!open) setOpen(true);
            setActive(i);
          }
        }}
        className={cn(
          "field flex items-center justify-between gap-2 text-left tabular-nums",
          open && "border-ink",
          className,
        )}
      >
        <span className="truncate">
          {options[picked] && display ? display(options[picked]) : options[picked]?.label}
        </span>
        <ChevronDown
          className={cn("text-ink-3 size-4 shrink-0 transition-transform", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {open &&
        place &&
        createPortal(
          <ul
            ref={list}
            id={`${id}-list`}
            role="listbox"
            aria-label={label}
            style={{
              left: place.left,
              top: place.top,
              minWidth: Math.max(place.width, listWidth ?? 88),
              maxHeight: MAX_LIST,
              transform: place.up ? "translateY(-100%)" : undefined,
            }}
            className="bg-surface border-line fixed z-[200] overflow-y-auto rounded-xl border p-1 shadow-[0_12px_32px_rgba(23,20,15,0.14)]"
          >
            {options.map((o, i) => {
              const on = i === picked;
              return (
                <li
                  key={String(o.value)}
                  id={`${id}-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={on}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(i)}
                  className={cn(
                    "flex h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 text-sm tabular-nums",
                    on && "bg-honey-tint font-semibold",
                    i === active && !on && "bg-subtle",
                  )}
                >
                  {o.label}
                  {on && <Check className="text-ink size-4" strokeWidth={2} aria-hidden />}
                </li>
              );
            })}
          </ul>,
          document.body,
        )}
    </>
  );
}
