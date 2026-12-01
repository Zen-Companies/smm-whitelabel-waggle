import { Check, Pencil, Undo2 } from "lucide-react";
import { PlatformMark } from "@/components/app/platform-mark";

// The launch plan's merged "What you missed" (Jason, 1 Dec): five short lines of what Waggle does,
// text left, logos or an icon right. On the first visit and every return visit (Febron, 2 Dec).

const INBOX = ["instagram", "facebook", "tiktok"] as const;
const POSTING = ["instagram", "facebook", "tiktok", "linkedin", "youtube"] as const;

function Marks({ ids, more }: { ids: readonly string[]; more?: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5" aria-hidden>
      {ids.map((id) => (
        <PlatformMark key={id} platform={id} size={22} />
      ))}
      {more ? <span className="text-ink-3 text-sm font-semibold">+{more}</span> : null}
    </span>
  );
}

const ICON = "text-ink-3 size-5 shrink-0";

export function WaggleHandles({ postingMore = 9 }: { postingMore?: number }) {
  const rows: { text: string; end: React.ReactNode }[] = [
    { text: "Every DM and comment, one inbox", end: <Marks ids={INBOX} /> },
    { text: "Replies drafted in your words", end: <Pencil className={ICON} aria-hidden /> },
    { text: "You approve, or let it auto-reply", end: <Check className={ICON} aria-hidden /> },
    { text: "Post once to every account", end: <Marks ids={POSTING} more={postingMore} /> },
    { text: "Undo any reply for 8 seconds", end: <Undo2 className={ICON} aria-hidden /> },
  ];
  return (
    <section aria-labelledby="waggle-handles" className="flex flex-col">
      <h2
        id="waggle-handles"
        className="text-ink-3 font-mono text-[13px] font-semibold tracking-[0.12em] uppercase"
      >
        Waggle handles all of it
      </h2>
      <ul className="flex flex-col">
        {rows.map((r) => (
          <li
            key={r.text}
            className="border-line flex min-h-12 items-center justify-between gap-3 border-b py-2.5 text-[15px] last:border-b-0"
          >
            <span className="min-w-0">{r.text}</span>
            {r.end}
          </li>
        ))}
      </ul>
    </section>
  );
}
