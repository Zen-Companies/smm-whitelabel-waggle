"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  approvePostAction,
  deleteHeldAction,
  sendBackAction,
  type ApproveState,
  type DeleteHeldState,
  type SendBackState,
} from "./approval-actions";
import { DateTimePicker, PickerShell } from "./date-time-picker";
import type { PickerContext } from "./post-actions";
import { NOTE_MAX } from "./approval";
import { dayKeyIn, fromWallClock } from "./post-time";

// Drafts and approval (Posts Round 5, part 2): Approve / Edit / Send back with a note for Owners
// and Admins (Today, the post panel), Delete for a draft or a held post. Everything is answered
// in place (design.md §5): no toasts, no browser dialogs.

/**
 * Approve, Edit and Send back with a note. When the time the Editor picked has passed, Approve
 * asks in place "Post now or pick a new time"; nothing goes out on its own.
 */
export function ApprovalControls({
  postId,
  editHref,
  picker,
}: {
  postId: string;
  editHref: string;
  picker: PickerContext;
}) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ApproveState | null>(null);
  const [picking, setPicking] = useState(false);
  const [sendingBack, setSendingBack] = useState(false);
  const [back, backAction, backPending] = useActionState<SendBackState, FormData>(
    sendBackAction,
    {},
  );
  const today = dayKeyIn(new Date(), picker.timeZone);
  const [tomorrow] = useState(() =>
    dayKeyIn(new Date(Date.now() + 24 * 3_600_000), picker.timeZone),
  );
  const approve = (input: { postNow?: boolean; at?: string } = {}) =>
    startTransition(async () => {
      setResult(await approvePostAction({ postId, ...input }));
    });

  if (back.done) {
    return (
      <p role="status" className="text-ink-2 text-sm">
        Sent back. They see your note on the post.
      </p>
    );
  }
  if (result && "done" in result) {
    return (
      <div className="flex flex-col gap-1">
        <p role="status" className="bg-success-soft text-success rounded-xl px-3 py-2 text-sm">
          {result.done}
        </p>
        {result.repeatProblem && (
          <p role="alert" className="text-danger text-sm">
            {result.repeatProblem}
          </p>
        )}
      </div>
    );
  }
  const passed = result && "passed" in result ? result : null;
  return (
    <div className="flex w-full flex-col gap-2">
      {passed ? (
        <div
          role="status"
          className="bg-honey-tint text-honey-text flex flex-col gap-2 rounded-xl px-3 py-2.5 text-sm"
        >
          <span className="min-w-[200px]">
            <b className="font-semibold">The time they picked has passed.</b>{" "}
            {passed.canPostNow ? "Post now or pick a new time." : "Pick a new time for it."}
          </span>
          <div className="flex flex-wrap gap-2">
            {passed.canPostNow && (
              <Button
                type="button"
                variant="primary"
                disabled={pending}
                onClick={() => approve({ postNow: true })}
              >
                {pending ? "Approving…" : "Post now"}
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => setPicking(true)}
            >
              Pick a new time
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="primary" disabled={pending} onClick={() => approve()}>
            {pending ? "Approving…" : "Approve"}
          </Button>
          <Link href={editHref} scroll={false} className={buttonVariants({ variant: "secondary" })}>
            Edit
          </Link>
          {!sendingBack && (
            <Button type="button" variant="secondary" onClick={() => setSendingBack(true)}>
              Send back with a note
            </Button>
          )}
        </div>
      )}
      {result && "error" in result && (
        <p role="alert" className="text-danger text-sm">
          {result.error}
        </p>
      )}
      {sendingBack && (
        <form action={backAction} className="flex flex-col gap-2">
          <input type="hidden" name="postId" value={postId} />
          <label htmlFor={`note-${postId}`} className="text-sm font-medium">
            Your note to them
          </label>
          <textarea
            id={`note-${postId}`}
            name="note"
            rows={3}
            maxLength={NOTE_MAX}
            placeholder="Can we say the soup is back from Monday?"
            className="field min-h-20 py-2"
          />
          {back.error && (
            <p role="alert" className="text-danger text-sm">
              {back.error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="ink" disabled={backPending}>
              {backPending ? "Sending back…" : "Send back"}
            </Button>
            <Button type="button" variant="quiet" onClick={() => setSendingBack(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {picking && (
        // Centred like the composer's picker (1 Dec): in place it stretched across Today's card.
        <PickerShell
          placement="popover"
          wide
          onDismiss={() => setPicking(false)}
          label="Pick a new time"
        >
          <DateTimePicker
            start={{ day: tomorrow, time: "09:00" }}
            today={today}
            timeZone={picker.timeZone}
            chips={picker.chips}
            busyDays={picker.busyDays}
            verb="Approve for"
            title="Pick a new time"
            wide
            pending={pending}
            onCancel={() => setPicking(false)}
            onPick={(day, time) => {
              setPicking(false);
              approve({ at: fromWallClock(day, time, picker.timeZone).toISOString() });
            }}
          />
        </PickerShell>
      )}
    </div>
  );
}

/** Delete a draft or a held post, confirmed in place. */
export function DeleteHeldButton({
  postId,
  what = "draft",
  onDone,
}: {
  postId: string;
  what?: "draft" | "post";
  onDone?: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [state, action, pending] = useActionState<DeleteHeldState, FormData>(async (prev, data) => {
    const r = await deleteHeldAction(prev, data);
    if (r.done) onDone?.();
    return r;
  }, {});
  if (state.done) {
    return (
      <p role="status" className="text-ink-2 text-sm">
        {what === "draft" ? "Draft deleted." : "Deleted."}
      </p>
    );
  }
  if (!asking) {
    return (
      <Button type="button" variant="quiet" onClick={() => setAsking(true)}>
        {what === "draft" ? "Delete draft" : "Delete"}
      </Button>
    );
  }
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="postId" value={postId} />
      <span className="text-sm">
        {what === "draft" ? "Delete this draft?" : "Delete this post?"} It can&apos;t be brought
        back.
      </span>
      <Button type="submit" variant="ink" disabled={pending}>
        {pending ? "Deleting…" : "Delete"}
      </Button>
      <Button type="button" variant="quiet" onClick={() => setAsking(false)}>
        Keep it
      </Button>
      {state.error && (
        <span role="alert" className="text-danger w-full text-sm">
          {state.error}
        </span>
      )}
    </form>
  );
}
