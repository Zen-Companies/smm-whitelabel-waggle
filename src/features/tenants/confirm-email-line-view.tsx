"use client";

import { Mail } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { settingsHref } from "@/lib/routes";
import { resendEmailConfirmation, type ResendState } from "./actions";

/**
 * The line on top until the email is confirmed (hotfix 21 Nov; restyled 24 Nov as the app's
 * standard banner: icon, message, actions on the right). Feedback in place, no toasts.
 */
export function ConfirmEmailLineView({ email }: { email: string }) {
  const [state, action, pending] = useActionState<ResendState>(resendEmailConfirmation, {});
  return (
    <div role="status" className="banner text-[13.5px]">
      <Mail className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
      {/* HIG pass (7 Dec): on a phone the message takes the full width and the buttons wrap to
          their own row under it (squeezed beside them, the email broke mid-word). */}
      <div className="flex min-w-0 flex-1 basis-[calc(100%-32px)] flex-col gap-0.5 sm:basis-0">
        <b className="font-semibold">Confirm your email</b>
        <span className="text-ink-2">
          {state.sent ? "We sent a new link to " : "We sent a link to "}
          <b className="text-ink font-semibold [overflow-wrap:anywhere]">{email}</b>. Open it to
          keep getting Waggle&apos;s emails.
        </span>
        {state.error && <span className="text-danger text-[12.5px]">{state.error}</span>}
      </div>
      <div className="flex shrink-0 items-center gap-3 pl-[30px] sm:pl-0">
        <form action={action}>
          <button
            type="submit"
            disabled={pending || state.sent}
            className="border-line bg-surface hover:border-honey inline-flex min-h-11 items-center rounded-xl border px-3.5 text-[13px] font-semibold disabled:opacity-60 sm:min-h-9 sm:rounded-lg sm:px-3"
          >
            {pending ? "Sending…" : state.sent ? "Sent" : "Send again"}
          </button>
        </form>
        <Link
          href={settingsHref("account")}
          className="text-ink-2 inline-flex min-h-11 items-center text-[13px] font-semibold sm:min-h-0"
        >
          Change email
        </Link>
      </div>
    </div>
  );
}
