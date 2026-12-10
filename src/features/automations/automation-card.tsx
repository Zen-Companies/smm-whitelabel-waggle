"use client";

import Link from "next/link";
import { useActionState, useOptimistic } from "react";
import { Chip } from "@/components/app/chip";
import { Switch } from "@/components/app/switch";
import { UpgradeLink } from "@/features/billing/client";
import { platformLabel } from "@/lib/social/platforms";
import {
  changeFlow,
  changeSequence,
  saveFollowupsAction,
  toggleCommentDm,
  type AutomationFormState,
} from "./actions";
import type { AutomationCard } from "./cards";

// My automations' cards (board "RAutomationsNoTabs", approved 10 Dec): the switch uses each kind's
// own on/off action from before (owner and admin only, checked again on the server); "Edit
// details" opens today's editor. Delete lives in the editor and comes back here as an Undo line.

/** The follow-ups card's data (its editor is the Follow up quiet leads card from before). */
export interface FollowupsInfo {
  included: boolean;
  settings: {
    enabled: boolean;
    waitHours: number;
    message: string;
    template: string | null;
  } | null;
  platforms: string[];
}

/** One switch, sending the kind's own on/off action. */
async function toggle(prev: AutomationFormState, data: FormData): Promise<AutomationFormState> {
  const kind = String(data.get("kind"));
  if (kind === "comment") return toggleCommentDm(prev, data);
  if (kind === "sequence") return changeSequence(prev, data);
  return changeFlow(prev, data);
}

/** The card's switch: on/off at once (optimistic), the error in place. */
export function CardSwitch({
  card,
  canEdit,
  onError,
}: {
  card: AutomationCard;
  canEdit: boolean;
  onError?: (error: string | undefined) => void;
}) {
  const [on, setOn] = useOptimistic(card.on);
  const [, action, pending] = useActionState<AutomationFormState, FormData>(async (prev, data) => {
    setOn(!card.on);
    const next = await toggle(prev, data);
    onError?.(next.error);
    return next;
  }, {});
  return (
    <form action={action} className="flex min-h-11 shrink-0 items-center">
      <input type="hidden" name="kind" value={card.kind} />
      <input type="hidden" name="id" value={card.id} />
      {card.kind === "comment" ? (
        <input type="hidden" name="on" value={card.on ? "no" : "yes"} />
      ) : (
        <input type="hidden" name="op" value={card.on ? "off" : "on"} />
      )}
      <Switch
        type="submit"
        on={on}
        disabled={!canEdit || pending}
        label={`${card.name}: on`}
        // HIG: a 44px tap area around the 24px switch.
        className="before:absolute before:-inset-2.5 before:content-['']"
      />
    </form>
  );
}

/** The follow-ups switch: saves its settings with on/off flipped; never set: opens its editor. */
export function FollowupsSwitch({
  info,
  canEdit,
  onOpen,
  onError,
}: {
  info: FollowupsInfo;
  canEdit: boolean;
  onOpen: () => void;
  onError?: (error: string | undefined) => void;
}) {
  const s = info.settings;
  const current = !!(info.included && s?.enabled);
  const [on, setOn] = useOptimistic(current);
  const [, action, pending] = useActionState<AutomationFormState, FormData>(async (prev, data) => {
    setOn(!current);
    const next = await saveFollowupsAction(prev, data);
    onError?.(next.error);
    return next;
  }, {});
  const label = "Follow up quiet leads: on";
  const tap = "before:absolute before:-inset-2.5 before:content-['']";
  if (!info.included || !canEdit) {
    return (
      <span className="flex min-h-11 shrink-0 items-center">
        <Switch type="button" on={current} disabled label={label} />
      </span>
    );
  }
  if (!s) {
    return (
      <span className="flex min-h-11 shrink-0 items-center">
        <Switch type="button" on={false} label={label} onClick={onOpen} className={tap} />
      </span>
    );
  }
  return (
    <form action={action} className="flex min-h-11 shrink-0 items-center">
      {!current && <input type="hidden" name="enabled" value="on" />}
      <input type="hidden" name="waitHours" value={s.waitHours} />
      <input type="hidden" name="message" value={s.message} />
      {s.template && <input type="hidden" name="template" value={s.template} />}
      <Switch type="submit" on={on} disabled={pending} label={label} className={tap} />
    </form>
  );
}

const STATE_WORD: Record<AutomationCard["state"], string> = {
  on: "",
  off: "off",
  paused: "paused",
  draft: "draft",
};

/** "Instagram, Facebook · paused". */
export function whereLine(platforms: string[], state: AutomationCard["state"]): string {
  const names = [...new Set(platforms)].map(platformLabel).join(", ");
  const word = STATE_WORD[state];
  return [names, word].filter(Boolean).join(" · ");
}

/** One automation in the full list. */
export function FullCard({
  card,
  canEdit,
  error,
  onError,
  onEdit,
  onChangeInChat,
}: {
  card: AutomationCard;
  canEdit: boolean;
  error?: string;
  onError: (error: string | undefined) => void;
  onEdit: () => void;
  /** Comment to DM (part 2, decision 2): a fresh chat that starts from this card. */
  onChangeInChat?: () => void;
}) {
  return (
    <li className="card flex flex-col gap-1.5 px-4 py-3.5">
      <div className="flex items-center gap-3">
        <h3 className="min-w-0 flex-1 text-base font-semibold">{card.name}</h3>
        <CardSwitch card={card} canEdit={canEdit} onError={onError} />
      </div>
      <p className="text-ink-2 text-sm">{card.line}</p>
      {card.link && <span className="font-mono text-sm break-all">{card.link}</span>}
      <p className="text-sm">
        {card.results.map((r, i) => (
          <span key={r.label}>
            {i > 0 && " · "}
            <b className="font-semibold tabular-nums">{r.n}</b> {r.label}
          </span>
        ))}
      </p>
      {card.week && <p className="meta">{card.week}</p>}
      <p className="meta">{whereLine(card.platforms, card.state)}</p>
      {card.hold && <HoldLine note={card.hold} />}
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      {/* Read-only for members; a link's QR code stays reachable for everyone, as before. */}
      <div className="mt-1 flex flex-wrap gap-x-5">
        {onChangeInChat && (
          <button type="button" onClick={onChangeInChat} className="action-link min-h-11">
            Change in chat
          </button>
        )}
        {(canEdit || card.kind === "link") && (
          <button type="button" onClick={onEdit} className="action-link text-ink-2 min-h-11">
            Edit details
          </button>
        )}
      </div>
    </li>
  );
}

/** Follow up quiet leads as a card in the list (Team tag; plan gating as before). */
export function FollowupsFullCard({
  info,
  line,
  canEdit,
  error,
  onError,
  onEdit,
}: {
  info: FollowupsInfo;
  line: string;
  canEdit: boolean;
  error?: string;
  onError: (error: string | undefined) => void;
  onEdit: () => void;
}) {
  const on = !!(info.included && info.settings?.enabled);
  return (
    <li className="card flex flex-col gap-1.5 px-4 py-3.5">
      <div className="flex items-center gap-3">
        <h3 className="min-w-0 text-base font-semibold">Follow up quiet leads</h3>
        <Chip className="bg-ink text-surface">Team</Chip>
        <span className="flex-1" />
        <FollowupsSwitch info={info} canEdit={canEdit} onOpen={onEdit} onError={onError} />
      </div>
      <p className="text-ink-2 text-sm">{line}</p>
      <p className="meta">{whereLine(info.platforms, on ? "on" : "off") || (on ? "" : "off")}</p>
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      {info.included ? (
        <button type="button" onClick={onEdit} className="action-link text-ink-2 mt-1 self-start">
          Edit details
        </button>
      ) : (
        // Opens the Team pop-up over this page (23 Nov), never a trip to the plans.
        <UpgradeLink reason="follow_ups" className="action-link mt-1 w-fit text-sm">
          Follow up with Team
        </UpgradeLink>
      )}
    </li>
  );
}

/** `Deleted "<name>". Undo` in the card's place while the delete waits. */
export function UndoLine({ name, onUndo }: { name: string; onUndo: () => void }) {
  return (
    <li className="bg-honey-tint flex min-h-11 items-center gap-2 rounded-md py-1 pr-1 pl-3">
      <span role="status" className="text-ink-2 min-w-0 flex-1 truncate">
        Deleted &quot;{name}&quot;.
      </span>
      <button
        type="button"
        onClick={onUndo}
        className="text-honey-text flex min-h-11 shrink-0 items-center rounded-md px-3 font-semibold"
      >
        Undo
      </button>
    </li>
  );
}

/** "Paused: Instagram disconnected · Reconnect" (part 3, decisions 11–13). */
export function HoldLine({ note }: { note: NonNullable<AutomationCard["hold"]> }) {
  return (
    <p className="flex flex-wrap items-center gap-x-1 text-sm">
      <span className="text-ink-2">{note.line} ·</span>
      <Link href={note.href} className="action-link flex min-h-11 items-center">
        {note.action}
      </Link>
    </p>
  );
}
