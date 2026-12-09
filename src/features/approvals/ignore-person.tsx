"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { ignoredLine, ignoringLine, undoLineStale, undoMsLeft } from "./ignore-words";
import { ignorePersonAction, unignorePersonAction } from "./ignore-person-actions";

// Ignore a person (approved 9 Dec, board "Ignore a person"). One tap on "Ignore this person"
// ignores (no confirm box); back in the Inbox, "<name> is ignored. Undo" stands in the row's place
// for a few seconds (the Undo-in-place pattern of topic-undo.tsx, design.md §5). The Ignore has
// already happened on the server, so leaving the page loses nothing but the chance to undo.

type Pending = {
  itemId: string;
  /** The Inbox row it was (by sender), so the line goes once the row is back after Undo. */
  groupKey: string | null;
  name: string;
  /** Where the row was in the list. */
  index: number;
  /** When the Ignore happened (a line not shown within UNDO_LINE_WAIT_MS is dropped). */
  ignoredAt: number;
  /**
   * When the Undo line first showed in the Inbox; null until then. The 6 seconds start here, not
   * at the tap, so the trip back to the Inbox doesn't eat into them (staging test, 9 Dec).
   */
  at: number | null;
  restoring?: boolean;
  error?: string;
};

let pending: Pending | null = null;
const listeners = new Set<() => void>();
function setPending(next: Pending | null) {
  pending = next;
  for (const l of listeners) l();
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
const usePending = () =>
  useSyncExternalStore(
    subscribe,
    () => pending,
    () => null,
  );

/** At the bottom of the Customer panel: quiet grey text, a 44px target, no confirm. */
export function IgnorePersonLink({
  itemId,
  groupKey,
  name,
  index,
  backHref,
}: {
  itemId: string;
  groupKey: string | null;
  name: string;
  index: number;
  backHref: string;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <div className="flex flex-col">
      <button
        type="button"
        disabled={busy}
        aria-busy={busy || undefined}
        onClick={() =>
          start(async () => {
            setError(undefined);
            const res = await ignorePersonAction(itemId);
            if ("error" in res) {
              setError(res.error);
              return;
            }
            setPending({
              itemId,
              groupKey,
              name,
              index: Math.max(0, index),
              ignoredAt: Date.now(),
              at: null,
            });
            router.push(backHref);
          })
        }
        className="text-ink-3 hover:text-ink-2 -ml-1 flex min-h-11 items-center self-start px-1 text-[13px] disabled:opacity-60"
      >
        Ignore this person
      </button>
      {error && (
        <p role="alert" className="text-danger text-[13px]">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The Inbox list's rows, with "<name> is ignored. Undo" in the ignored person's place for a few
 * seconds. Rows come rendered from the server.
 */
export function IgnoreUndoRows({
  items,
  className,
  label,
}: {
  items: { itemId: string; groupKey: string | null; row: React.ReactNode }[];
  className?: string;
  label?: string;
}) {
  const p = usePending();

  // Time's up: the line goes (unless an Undo is on its way). Counted from when it first showed.
  useEffect(() => {
    if (!p || p.restoring) return;
    const left = undoMsLeft(p.at, Date.now());
    if (left === null) return;
    const timer = setTimeout(() => {
      if (pending === p) setPending(null);
    }, left);
    return () => clearTimeout(timer);
  }, [p]);

  const back =
    !!p && items.some((i) => i.itemId === p.itemId || (!!p.groupKey && i.groupKey === p.groupKey));
  // Undo done: the line goes once the row is back in the list.
  useEffect(() => {
    if (back && p?.restoring && pending === p) setPending(null);
  }, [back, p]);

  const rows = items.map((i) => <Fragment key={i.itemId}>{i.row}</Fragment>);
  if (p && !back) {
    rows.splice(Math.min(p.index, rows.length), 0, <UndoRow key={`undo-${p.itemId}`} p={p} />);
  }
  return (
    <ul aria-label={label} className={className}>
      {rows}
    </ul>
  );
}

function UndoRow({ p }: { p: Pending }) {
  const router = useRouter();
  const [, start] = useTransition();
  // Shown: the 6 seconds start now (or, back in the Inbox long after the Ignore, it goes).
  useEffect(() => {
    if (p.at !== null || pending !== p) return;
    const now = Date.now();
    setPending(undoLineStale(p.ignoredAt, now) ? null : { ...p, at: now });
  }, [p]);
  return (
    <li className="bg-honey-tint flex min-h-11 items-center gap-2 rounded-[14px] py-1 pr-1 pl-3">
      <span role="status" className="text-ink-2 min-w-0 flex-1 truncate">
        {p.error ?? ignoredLine(p.name)}
      </span>
      <button
        type="button"
        disabled={p.restoring}
        aria-busy={p.restoring || undefined}
        onClick={() =>
          start(async () => {
            setPending({ ...p, restoring: true, error: undefined });
            const res = await unignorePersonAction(p.itemId, "undo");
            if ("error" in res) {
              // Keep the line so they can try again.
              setPending({ ...p, restoring: false, error: res.error, at: Date.now() });
              return;
            }
            // Keep the line until the refreshed list has the row back (no blank moment).
            router.refresh();
          })
        }
        className="text-honey-text flex min-h-11 shrink-0 items-center rounded-md px-3 font-semibold disabled:opacity-60"
      >
        Undo
      </button>
    </li>
  );
}

/**
 * At the top of an ignored person's conversation: one quiet line, no card. Stop ignoring for
 * Owners and Admins; new messages are answered again, hidden ones stay hidden.
 */
export function IgnoringLine({
  itemId,
  name,
  canChange,
}: {
  itemId: string;
  name: string;
  canChange: boolean;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <div className="flex flex-wrap items-center gap-x-1 px-5 pt-2 text-[13px]">
      <p className="text-ink-2">{ignoringLine(name)}</p>
      {canChange && (
        <button
          type="button"
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={() =>
            start(async () => {
              setError(undefined);
              const res = await unignorePersonAction(itemId, "conversation");
              if ("error" in res) {
                setError(res.error);
                return;
              }
              router.refresh();
            })
          }
          className="text-honey-text flex min-h-11 items-center px-1 font-semibold disabled:opacity-60"
        >
          Stop ignoring
        </button>
      )}
      {error && (
        <p role="alert" className="text-danger w-full">
          {error}
        </p>
      )}
    </div>
  );
}

/** Settings › Ignored people: one person's Stop ignoring. */
export function StopIgnoringButton({ itemId }: { itemId: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <span className="flex shrink-0 flex-col items-end">
      <button
        type="button"
        disabled={busy}
        aria-busy={busy || undefined}
        onClick={() =>
          start(async () => {
            setError(undefined);
            const res = await unignorePersonAction(itemId, "settings");
            if ("error" in res) {
              setError(res.error);
              return;
            }
            router.refresh();
          })
        }
        className="text-honey-text flex min-h-11 items-center px-2 text-sm font-semibold disabled:opacity-60"
      >
        Stop ignoring
      </button>
      {error && (
        <span role="alert" className="text-danger text-[13px]">
          {error}
        </span>
      )}
    </span>
  );
}
