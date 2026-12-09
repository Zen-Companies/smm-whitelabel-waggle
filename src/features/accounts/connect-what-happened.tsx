"use client";

import { useId, useState, useTransition } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  OWNER_NOTE_MAX,
  OWNER_REASON_LABEL,
  OWNER_REASONS,
  type OwnerReason,
} from "./connect-insight";
import { giveConnectReason } from "./connect-trace-actions";

// "What happened?" chips (8 Dec), on their own so the computer's question box and the phone's
// "Didn't finish?" note (9 Dec) share them. Saves the owner's reason on the try; "Something else"
// opens a short note. `small`: the phone note's smaller chips under its buttons.

const CHIP =
  "border-line-strong bg-surface text-ink hover:bg-subtle inline-flex items-center rounded-full border font-medium disabled:opacity-60";

export function WhatHappenedChips({
  attemptId,
  small = false,
  onSaved,
}: {
  attemptId: string;
  small?: boolean;
  /** Called once the reason is saved. */
  onSaved: () => void;
}) {
  const [other, setOther] = useState(false);
  const [note, setNote] = useState("");
  const [failed, setFailed] = useState(false);
  const [saving, startSaving] = useTransition();
  const noteId = useId();

  const send = (reason: OwnerReason, withNote: string | null) =>
    startSaving(async () => {
      setFailed(false);
      const r = await giveConnectReason({
        attemptId,
        reason,
        note: withNote ?? undefined,
      }).catch(() => ({ ok: false }));
      if (r.ok) onSaved();
      else setFailed(true);
    });

  return (
    <>
      <div className={cn("flex flex-wrap", small ? "gap-1.5" : "gap-2")}>
        {OWNER_REASONS.map((r) => (
          <button
            key={r}
            type="button"
            disabled={saving}
            aria-pressed={r === "other" ? other : undefined}
            onClick={() => (r === "other" ? setOther(true) : send(r, null))}
            className={cn(
              CHIP,
              // 44px targets either way (design.md §9); the phone's chips read smaller.
              small ? "min-h-11 px-3 text-[13px]" : "min-h-11 px-4 text-sm",
              r === "other" && other && "border-honey",
            )}
          >
            {OWNER_REASON_LABEL[r]}
          </button>
        ))}
      </div>
      {other && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send("other", note.trim() || null);
          }}
        >
          <label htmlFor={noteId} className="sr-only">
            What happened? (optional)
          </label>
          <input
            id={noteId}
            type="text"
            value={note}
            maxLength={OWNER_NOTE_MAX}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What happened? (optional)"
            autoComplete="off"
            className="border-line-strong bg-surface min-h-11 min-w-0 flex-1 basis-56 rounded-md border px-3 text-sm"
          />
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? "Sending…" : "Send"}
          </Button>
        </form>
      )}
      {failed && (
        <p role="alert" className="text-danger">
          Couldn&apos;t save that. Please try again.
        </p>
      )}
    </>
  );
}
