"use client";

import { useState } from "react";
import { cn } from "cn";
import { Switch } from "@/components/app/switch";
import { MenuSelect, type MenuOption } from "@/components/ui/menu-select";
import {
  DAY_KEYS,
  DAY_LABEL,
  dayName,
  formatHours,
  openDaysOf,
  weekOf,
  type OpenDay,
  type Week,
} from "./chat-hours";
import { Said } from "./fix-editors";
import { PRIMARY, QUIET } from "./setup-frame";

// The week editor (user change, 23 Nov, as the replica's): seven rows, Mon to Sun, each a real
// switch (open or closed) with from and to times when open. What customers will see is written
// under it, from the week (never from the AI). Copied from the replica's HoursForm (24 Nov):
// "From what you said" over it when typing opened it; no "Same every day" (the replica has none).

/** Pure: a time as a clock shows it, "9:00 AM", "12:30 PM" (minutes always, a space before AM). */
export function clockLabel(m: number): string {
  const h = Math.floor(m / 60) % 24;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Every half hour of the day, plus the current time if it's off the grid. */
const HALF_HOURS: MenuOption<number>[] = Array.from({ length: 48 }, (_, i) => ({
  value: i * 30,
  label: clockLabel(i * 30),
}));
function timeOptions(current: number): MenuOption<number>[] {
  if (current % 30 === 0) return HALF_HOURS;
  return [...HALF_HOURS, { value: current, label: clockLabel(current) }].sort(
    (a, b) => a.value - b.value,
  );
}

export function HoursCard({
  days,
  hint = "",
  busy,
  onSave,
  onCancel,
}: {
  /** What the owner typed, when that opened the editor. */
  hint?: string;
  /** The prefill: the open days (the rest closed). */
  days: OpenDay[];
  busy: boolean;
  onSave: (days: OpenDay[]) => void;
  /** No Cancel where "Skip for now" is the way out (the missing hours). */
  onCancel?: () => void;
}) {
  const [base] = useState<Week>(() => weekOf(days));
  const [week, setWeek] = useState<Week>(base);
  const set = (i: number, d: Partial<Week[number]>) =>
    setWeek((w) => w.map((x, n) => (n === i ? { ...x, ...d } : x)));
  const anyOpen = week.some((d) => d.open);
  return (
    <div className="flex flex-col gap-2">
      <Said hint={hint} />
      <div className="card flex flex-col gap-2 px-2.5 py-2.5 sm:px-3">
        <ul className="flex flex-col" aria-label="Opening hours">
          {DAY_KEYS.map((key, i) => {
            const d = week[i];
            const changed = JSON.stringify(d) !== JSON.stringify(base[i]);
            return (
              <li
                key={key}
                className={cn(
                  "flex min-h-11 items-center gap-1 rounded-lg px-1 py-1 sm:gap-2.5 sm:px-1.5",
                  changed && "bg-honey-tint",
                )}
              >
                <span className="w-7 shrink-0 text-[13px] font-medium sm:w-8 sm:text-[13.5px]">
                  {DAY_LABEL[key]}
                </span>
                <Switch
                  type="button"
                  on={d.open}
                  label={`Open on ${dayName(key)}`}
                  disabled={busy}
                  onClick={() => set(i, { open: !d.open })}
                />
                <span className="ml-auto flex items-center gap-1">
                  {d.open ? (
                    <>
                      {/* Waggle's own dropdown (as the post scheduler's time), every half
                          hour, never the browser's time box (Febron, 2 Dec). */}
                      <MenuSelect
                        label={`${dayName(key)} opens at`}
                        value={d.from}
                        options={timeOptions(d.from)}
                        onChange={(m) => set(i, { from: m })}
                        className="w-[4.75rem] px-2 text-[12px] tabular-nums sm:w-[6.5rem] sm:px-3 sm:text-[13px] [&>svg]:hidden sm:[&>svg]:block"
                      />
                      <span aria-hidden className="text-ink-3">
                        –
                      </span>
                      <MenuSelect
                        label={`${dayName(key)} closes at`}
                        value={d.to}
                        options={timeOptions(d.to)}
                        onChange={(m) => set(i, { to: m })}
                        className="w-[4.75rem] px-2 text-[12px] tabular-nums sm:w-[6.5rem] sm:px-3 sm:text-[13px] [&>svg]:hidden sm:[&>svg]:block"
                      />
                    </>
                  ) : (
                    <span className="text-ink-3 text-[13px]">Closed</span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <p className="text-ink-2 px-1 text-[13px]" aria-live="polite">
        Customers will see <b className="text-ink font-semibold">{formatHours(week)}</b>
      </p>
      <span className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={PRIMARY}
          disabled={busy || !anyOpen}
          data-busy={busy || undefined}
          onClick={() => onSave(openDaysOf(week))}
        >
          {busy ? "Saving…" : "Save hours"}
        </button>
        {onCancel && (
          <button type="button" className={QUIET} disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        )}
      </span>
      {!anyOpen && <p className="text-ink-3 px-1 text-xs">Turn on at least one day to save.</p>}
    </div>
  );
}
