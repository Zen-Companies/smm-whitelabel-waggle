"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, Check } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { Sheet } from "@/components/app/sheet";
import { cn } from "cn";

export interface SortOption {
  key: string;
  /** The table's column name (Reached, Likes, …). */
  label: string;
  href: string;
  active: boolean;
  /** The current direction, for the active option. */
  dir: "asc" | "desc";
}

/**
 * Sort for the posts list on a phone (HIG pass part 2, 8 Dec): the table's column headers move to
 * a "Sort" button that opens the shared Sheet. Tapping the active option flips its direction, as
 * a column header does on a computer.
 */
export function PostsSortSheet({ options }: { options: SortOption[] }) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="border-line-strong hover:bg-subtle inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-[13px] font-semibold md:hidden"
      >
        <ArrowUpDown className="size-4" strokeWidth={1.75} aria-hidden />
        Sort
      </button>
      {open && (
        <Sheet labelledBy={titleId} onClose={() => setOpen(false)}>
          <p id={titleId} className="pb-2 font-semibold sm:pr-9">
            Sort
          </p>
          <ul className="flex flex-col">
            {options.map((o) => (
              <li key={o.key}>
                <Link
                  href={o.href}
                  scroll={false}
                  aria-current={o.active ? "true" : undefined}
                  onClick={() => setOpen(false)}
                  className={cn(
                    "hover:bg-subtle -mx-2 flex min-h-11 items-center gap-2 rounded-lg px-2 no-underline",
                    o.active ? "text-ink font-semibold" : "text-ink-2",
                  )}
                >
                  <span className="flex-1">{o.label}</span>
                  {o.active &&
                    (o.dir === "desc" ? (
                      <ArrowDown className="size-4" strokeWidth={2} aria-label="Highest first" />
                    ) : (
                      <ArrowUp className="size-4" strokeWidth={2} aria-label="Lowest first" />
                    ))}
                  {o.active && <Check className="text-honey-text size-4" aria-hidden />}
                </Link>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </>
  );
}
