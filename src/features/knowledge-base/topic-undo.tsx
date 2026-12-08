"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { deleteKbEntry, restoreKbEntry } from "./actions";
import { deletedLine, UNDO_DELETE_MS, undoRowIndex, type DeletedTopic } from "./undo-delete";

// Delete topic with Undo in the row's place (HIG board, approved 8 Dec; design.md §5). The topic
// just deleted is kept here, in memory, for the few seconds Undo shows; the delete itself has
// already happened, so closing the page loses nothing but the chance to undo.

type Pending = DeletedTopic & { deletedAt: number; restoring?: boolean; error?: string };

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

/** "Delete topic": quiet red, apart from Save; no confirm, Undo replaces it. */
export function DeleteTopicButton({ id, backHref }: { id: string; backHref: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <>
      {error && (
        <p role="alert" className="text-danger w-full text-sm">
          {error}
        </p>
      )}
      <Button
        type="button"
        variant="destructive"
        className="ml-auto"
        disabled={busy}
        onClick={() =>
          start(async () => {
            setError(undefined);
            const res = await deleteKbEntry(id);
            if ("error" in res) {
              setError(res.error);
              return;
            }
            if (res.deleted) setPending({ ...res.deleted, deletedAt: Date.now() });
            router.push(backHref);
          })
        }
      >
        Delete topic
      </Button>
    </>
  );
}

/**
 * The topic list's rows, with `Deleted "<topic>". Undo` in the deleted topic's place for a few
 * seconds. Rows come rendered from the server, in created order.
 */
export function TopicRows({
  items,
  after,
  className,
  label,
}: {
  items: { id: string; createdAt: string; row: React.ReactNode }[];
  /** Shown after the rows ("No topic matches."). */
  after?: React.ReactNode;
  className?: string;
  label?: string;
}) {
  const p = usePending();

  // Time's up: the line goes (unless an Undo is on its way).
  useEffect(() => {
    if (!p || p.restoring) return;
    const left = UNDO_DELETE_MS - (Date.now() - p.deletedAt);
    const timer = setTimeout(
      () => {
        if (pending === p) setPending(null);
      },
      Math.max(0, left),
    );
    return () => clearTimeout(timer);
  }, [p]);

  // Undo done: the line goes once the topic is back in the list.
  // (Only after Undo: right after Delete the old list still has it for a moment.)
  const back = !!p?.restoring && items.some((i) => i.id === p.id);
  useEffect(() => {
    if (back && pending === p) setPending(null);
  }, [back, p]);

  // The time check is the effect's job; here only "is it back in the list?".
  const at = p ? undoRowIndex(items, p, p.deletedAt) : null;
  if (items.length === 0 && at === null && !after) return null;

  const rows = items.map((i) => <Fragment key={i.id}>{i.row}</Fragment>);
  if (p && at !== null) rows.splice(at, 0, <UndoRow key={`undo-${p.id}`} topic={p} />);
  return (
    <ul aria-label={label} className={className}>
      {rows}
      {after}
    </ul>
  );
}

function UndoRow({ topic }: { topic: Pending }) {
  const router = useRouter();
  const [, start] = useTransition();
  return (
    <li className="bg-honey-tint flex min-h-11 items-center gap-2 rounded-md py-1 pr-1 pl-3">
      <span role="status" className="text-ink-2 min-w-0 flex-1 truncate">
        {topic.error ?? deletedLine(topic.title)}
      </span>
      <button
        type="button"
        disabled={topic.restoring}
        aria-busy={topic.restoring || undefined}
        onClick={() =>
          start(async () => {
            setPending({ ...topic, restoring: true, error: undefined });
            // The server restores its own saved copy (in the delete's audit row), by id.
            const res = await restoreKbEntry(topic.id);
            if ("error" in res) {
              // Keep the line (and the topic) so they can try again.
              setPending({ ...topic, restoring: false, error: res.error, deletedAt: Date.now() });
              return;
            }
            // Keep the line until the refreshed list has the topic back (no blank moment).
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
