"use client";

import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { Sheet } from "@/components/app/sheet";
import { cn } from "cn";
import { filterLabel, type Filter } from "./cards";

// My automations' filter as one compact control (board "RAutomationsPage", 11 Dec, fix ③): a
// button "All 7 ▾" instead of a row of tabs, so a phone has two levels of controls, not three. A
// menu on a computer, a bottom sheet on a phone (design.md §9.7).

const BUTTON =
  "border-line bg-surface hover:bg-subtle inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 text-sm font-medium transition-colors duration-150";
const ROW =
  "text-ink flex min-h-11 w-full items-center gap-3 rounded-[10px] px-3 text-left text-sm outline-none hover:bg-subtle data-[highlighted]:bg-subtle";

export function FilterPicker({
  filters,
  counts,
  value,
  onChange,
  wide,
}: {
  filters: readonly Filter[];
  counts: Record<Filter, number>;
  value: Filter;
  onChange: (f: Filter) => void;
  /** A computer: a menu; a phone: a sheet. */
  wide: boolean;
}) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const label = `${filterLabel(value)} ${counts[value]}`;
  const caption = (
    <>
      <span className="sr-only">Show: </span>
      {label}
      <ChevronDown className="text-ink-2 size-4" strokeWidth={2} aria-hidden />
    </>
  );

  if (wide) {
    return (
      <Menu.Root>
        <Menu.Trigger className={BUTTON}>{caption}</Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="start" sideOffset={6} className="z-50">
            <Menu.Popup className="border-line bg-surface w-[220px] rounded-[14px] border p-1.5 shadow-[var(--shadow-overlay)] outline-none">
              <Menu.RadioGroup value={value} onValueChange={(v: Filter) => onChange(v)}>
                {filters.map((f) => (
                  <Menu.RadioItem key={f} value={f} className={ROW}>
                    <span className="flex-1">{filterLabel(f)}</span>
                    <span className="text-ink-3 tabular-nums">{counts[f]}</span>
                    <span className="flex size-4 items-center">
                      <Menu.RadioItemIndicator>
                        <Check className="size-4" strokeWidth={2} aria-hidden />
                      </Menu.RadioItemIndicator>
                    </span>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    );
  }

  return (
    <>
      <button type="button" className={BUTTON} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {caption}
      </button>
      {open && (
        <Sheet labelledBy={titleId} onClose={() => setOpen(false)}>
          <h2 id={titleId} className="section-title pr-10">
            Show
          </h2>
          <ul className="mt-3 flex flex-col gap-1" role="radiogroup" aria-labelledby={titleId}>
            {filters.map((f) => (
              <li key={f}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={value === f}
                  className={cn(ROW, "min-h-12", value === f && "bg-subtle font-semibold")}
                  onClick={() => {
                    onChange(f);
                    setOpen(false);
                  }}
                >
                  <span className="flex-1">{filterLabel(f)}</span>
                  <span className="text-ink-3 tabular-nums">{counts[f]}</span>
                  <span className="flex size-4 items-center">
                    {value === f && <Check className="size-4" strokeWidth={2} aria-hidden />}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </>
  );
}
