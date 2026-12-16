"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { ChevronDown, X } from "lucide-react";
import { StateMark } from "@/components/app/state-mark";
import { appSwitchTip, connectHint, isPhoneAgent } from "@/lib/social/connect-hints";
import { isFinishPlatform } from "./connect-finish";
import {
  PhoneUnfinishedNote,
  rememberNoteDismissed,
  wasNoteDismissed,
} from "./connect-rescue-note";
import {
  connectTroubleTips,
  unfinishedNoteText,
  type UnfinishedConnect,
} from "./connect-unfinished";

// "Didn't finish?" and "Having trouble?" (approved 26 Nov): in place by the Connect button, never
// a toast (design.md §5). On a phone, for Instagram, Facebook and TikTok, the phone's note instead
// (board RPhoneConnectRescue, approved 9 Dec): computers keep today's words.

/**
 * The note for a connect that never came back: shows once the try is a minute old, goes at 2
 * hours, and × hides it for that try on this device. `tryAgain` starts a new connect the normal
 * way (the Connect button's own start, or the setup tile's form); `other` is setup's "Connect
 * another platform". Under the note, what the platform needs (7 Dec) and, on a phone, the app
 * tip (9 Dec).
 */
export function UnfinishedNote({
  unfinished,
  label,
  tryAgain,
  other = null,
}: {
  unfinished: UnfinishedConnect;
  label: string;
  tryAgain: ReactNode;
  other?: ReactNode;
}) {
  const [due, setDue] = useState(unfinished.showInMs === 0);
  const [over, setOver] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  // Known after mounting (the user agent is the browser's): null until then.
  const [phone, setPhone] = useState<boolean | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads browser storage once
    setDismissed(wasNoteDismissed(unfinished.id));
    setPhone(isPhoneAgent(navigator.userAgent));
    const show = window.setTimeout(() => setDue(true), unfinished.showInMs);
    const hide = window.setTimeout(() => setOver(true), unfinished.hideInMs);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(hide);
    };
  }, [unfinished.id, unfinished.showInMs, unfinished.hideInMs]);

  if (!due || over || dismissed || phone === null) return null;
  if (phone && isFinishPlatform(unfinished.platform)) {
    return (
      <PhoneUnfinishedNote
        platform={unfinished.platform}
        label={label}
        attemptId={unfinished.id}
        tryAgain={tryAgain}
        onDismiss={() => setDismissed(true)}
      />
    );
  }
  const detail = connectHint(unfinished.platform)?.detail;
  const tip = appSwitchTip(unfinished.platform, phone);
  const dismiss = () => {
    rememberNoteDismissed(unfinished.id);
    setDismissed(true);
  };
  return (
    <div
      role="status"
      className="border-honey-border bg-honey-tint flex basis-full flex-col gap-3 rounded-xl border p-3.5 text-sm"
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-1">
          <StateMark state="waiting" />
        </span>
        <p className="text-ink min-w-0 flex-1">{unfinishedNoteText(label)}</p>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Hide this note"
          className="text-ink-2 hover:text-ink hover:bg-subtle -m-1 grid size-11 shrink-0 place-items-center rounded-md"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {(detail || tip) && (
        <div className="text-ink-2 flex flex-col gap-1 pl-[22px] text-[13px]">
          {detail && <p>{detail}</p>}
          {tip && <p>{tip}</p>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {tryAgain}
        {other}
      </div>
    </div>
  );
}

/** "Having trouble?": the tips, opened in place under the Connect button. */
export function ConnectTrouble({
  className,
  row = false,
  buttonClassName = "",
  tipsClassName = "mt-2",
}: {
  className?: string;
  /** A row in setup's "Need help connecting?" sheet (16 Dec): the title stays, a chevron turns. */
  row?: boolean;
  /**
   * With `className="contents"` the button and the tips sit straight in the parent's flex row
   * (QA, 16 Dec: in Before you connect on a computer the tips opened inside the button row, ran off
   * the sheet and pushed Pick another / Continue out of view). Place each with these.
   */
  buttonClassName?: string;
  tipsClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={className ?? "basis-full"}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className={`${
          row
            ? "text-ink flex min-h-11 w-full cursor-pointer items-center gap-2 text-left text-[15px] font-semibold"
            : "text-ink-2 hover:text-ink inline-flex min-h-11 items-center text-xs font-semibold"
        } ${buttonClassName}`}
      >
        {row ? (
          <>
            Having trouble?
            <ChevronDown
              aria-hidden
              className={`text-ink-2 ml-auto size-4 transition-transform${open ? "rotate-180" : ""}`}
            />
          </>
        ) : open ? (
          "Hide tips"
        ) : (
          "Having trouble?"
        )}
      </button>
      {open && (
        <ul
          id={id}
          className={`bg-subtle text-ink-2 flex list-disc flex-col gap-1 rounded-xl py-2.5 pr-3 pl-7 text-[13px] whitespace-normal ${tipsClassName}`}
        >
          {connectTroubleTips().map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
