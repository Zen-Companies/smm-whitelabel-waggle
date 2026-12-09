"use client";

import { useActionState, useState } from "react";
import { SidePanel } from "@/components/app/side-panel";
import { EmptySpot } from "@/components/app/empty-spot";
import { PlatformMark } from "@/components/app/platform-mark";
import { Button } from "@/components/ui/button";
import type { CommentAutomation } from "@/lib/social/types";
import { deleteCommentDm, toggleCommentDm, type AutomationFormState } from "./actions";
import { CommentDmForm, type AutomationAccount } from "./comment-dm-form";

/** The brand's comment-to-DM automations with on/off, edit and delete, and "New". */
export function AutomationsList({
  automations,
  weekLines = {},
  accounts,
  canEdit,
}: {
  automations: CommentAutomation[];
  /** Automations round 2: "This post · this week: 18 sent · last 2 h ago", by automation id. */
  weekLines?: Record<string, string>;
  accounts: AutomationAccount[];
  canEdit: boolean;
}) {
  const [open, setOpen] = useState<"new" | string | null>(null);
  const editing = open && open !== "new" ? (automations.find((a) => a.id === open) ?? null) : null;
  return (
    <div className="flex flex-col gap-5">
      {automations.length === 0 && (
        <EmptySpot>
          No comment to DM yet. Pick a word; when someone comments it, Waggle sends them a message.
        </EmptySpot>
      )}
      {automations.length > 0 && (
        <ul className="card divide-line flex flex-col divide-y">
          {automations.map((a) => (
            <Row
              key={a.id}
              a={a}
              week={weekLines[a.id] ?? null}
              canEdit={canEdit}
              onEdit={() => setOpen(a.id)}
            />
          ))}
        </ul>
      )}
      {canEdit && open === null && (
        <Button
          type="button"
          variant="primary"
          className="self-start"
          onClick={() => setOpen("new")}
          disabled={!accounts.length}
        >
          New comment to DM
        </Button>
      )}
      {canEdit && open !== null && (
        <SidePanel
          label={editing ? `Edit “${editing.name}”` : "New comment to DM"}
          onClose={() => setOpen(null)}
        >
          <p className="text-ink-2 text-sm">
            When someone comments a word, Waggle sends them a message.
          </p>
          <CommentDmForm
            key={open}
            accounts={accounts}
            editing={editing}
            onDone={() => setOpen(null)}
          />
        </SidePanel>
      )}
      {!accounts.length && (
        <p className="meta">
          Connect Instagram, Facebook, TikTok, Threads, LinkedIn or YouTube first.
        </p>
      )}
    </div>
  );
}

function Row({
  a,
  week,
  canEdit,
  onEdit,
}: {
  a: CommentAutomation;
  week: string | null;
  canEdit: boolean;
  onEdit: () => void;
}) {
  const [state, toggle, toggling] = useActionState<AutomationFormState, FormData>(
    toggleCommentDm,
    {},
  );
  const [delState, remove, removing] = useActionState<AutomationFormState, FormData>(
    deleteCommentDm,
    {},
  );
  const [confirm, setConfirm] = useState(false);
  const words =
    a.trigger === "story_mention"
      ? "a story mention"
      : a.keywords.length
        ? a.keywords.map((k) => `“${k}”`).join(", ")
        : "any comment";
  return (
    <li className="flex flex-wrap items-start gap-3 px-4 py-3.5">
      <PlatformMark platform={a.platform} size={30} />
      <span className="flex min-w-[200px] flex-1 flex-col">
        <b className="font-semibold">{a.name}</b>
        {/* Automations round 2: where it runs and its week, from Zernio's run logs. */}
        {week && <span className="text-ink-2 text-sm">{week}</span>}
        <span className="meta">
          {words} · {a.postTitle ? `Post: ${a.postTitle}` : "Any post"} ·{" "}
          {a.stats.dmsSent || a.stats.triggered} sent
          {a.stats.dmsFailed ? ` · ${a.stats.dmsFailed} couldn't be sent` : ""}
          {a.stats.linkClicks ? ` · ${a.stats.linkClicks} link clicks` : ""}
        </span>
        {(state.error || delState.error) && (
          <span role="alert" className="text-danger text-sm">
            {state.error ?? delState.error}
          </span>
        )}
      </span>
      <span
        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${a.isActive ? "bg-success-soft text-success" : "bg-subtle text-ink-2"}`}
      >
        {a.isActive ? "On" : "Off"}
      </span>
      {canEdit && (
        <span className="flex flex-wrap items-center gap-1">
          <form action={toggle}>
            <input type="hidden" name="id" value={a.id} />
            <input type="hidden" name="on" value={a.isActive ? "no" : "yes"} />
            <Button type="submit" variant="quiet" disabled={toggling}>
              {a.isActive ? "Turn off" : "Turn on"}
            </Button>
          </form>
          <Button type="button" variant="quiet" onClick={onEdit}>
            Edit
          </Button>
          {confirm ? (
            <form action={remove} className="flex items-center gap-1">
              <input type="hidden" name="id" value={a.id} />
              <Button type="submit" variant="quiet" className="text-danger" disabled={removing}>
                Delete for good
              </Button>
              <Button type="button" variant="quiet" onClick={() => setConfirm(false)}>
                Keep
              </Button>
            </form>
          ) : (
            <Button type="button" variant="quiet" onClick={() => setConfirm(true)}>
              Delete
            </Button>
          )}
        </span>
      )}
    </li>
  );
}
