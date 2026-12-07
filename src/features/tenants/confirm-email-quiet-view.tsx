"use client";

import { X } from "lucide-react";
import { useActionState, useState, useSyncExternalStore } from "react";
import { resendEmailConfirmation, type ResendState } from "./actions";

const KEY = "waggle:confirm-line-hidden";
const noop = () => () => undefined;

/**
 * Onboarding fix 1 (4 Dec): during setup, one quiet line for someone who hasn't confirmed, so
 * Waggle can reach them when customers write. "Send again" answers in place (no toasts); the ×
 * hides it for this browser session.
 */
export function ConfirmEmailQuietView() {
  const [state, action, pending] = useActionState<ResendState>(resendEmailConfirmation, {});
  const hiddenStored = useSyncExternalStore(
    noop,
    () => sessionStorage.getItem(KEY) === "1",
    () => false,
  );
  const [hidden, setHidden] = useState(false);
  const hide = () => {
    sessionStorage.setItem(KEY, "1");
    setHidden(true);
  };
  if (hidden || hiddenStored) return null;
  return (
    <div
      role="status"
      className="text-ink-2 mx-auto flex w-full max-w-[1240px] flex-wrap items-center gap-x-2 gap-y-1 px-4 pt-3 text-[13px] md:px-8"
    >
      <span>Confirm your email so Waggle can tell you when customers write</span>
      <span aria-hidden>·</span>
      <form action={action}>
        <button
          type="submit"
          disabled={pending || state.sent}
          className="text-ink font-semibold underline-offset-2 hover:underline disabled:no-underline disabled:opacity-70"
        >
          {pending ? "Sending…" : state.sent ? "Sent. Check your inbox" : "Send again"}
        </button>
      </form>
      {state.error && <span className="text-danger">{state.error}</span>}
      <button
        type="button"
        onClick={hide}
        aria-label="Hide for now"
        title="Hide for now"
        className="hover:bg-subtle hover:text-ink ml-auto inline-flex size-8 items-center justify-center rounded-md"
      >
        <X className="size-4" strokeWidth={1.75} aria-hidden />
      </button>
    </div>
  );
}
