"use client";

import { useActionState } from "react";
import { Info, LoaderCircle, ShieldCheck } from "lucide-react";
import { savePhoneAfterSignup, type AccountState } from "./actions";
import { PhoneFields } from "./phone-fields";
import { PHONE_STEP_WHY } from "@/lib/phone";

/**
 * "Protect your account" (was "Where should we text you?" until 11 Dec), step 2 for every new owner (Walter's Phone screen, combined
 * onboarding approved 5 Dec): the number and the texting consent only, no code for now. Saved as
 * before (the consent proof and HighLevel's phone_saved), then Connect.
 */
export function PhoneScreenForm({
  next,
  viaGoogle = false,
}: {
  firstName?: string;
  next: string;
  /** Signed up with Google: say why they're asked (Google doesn't share the number). */
  viaGoogle?: boolean;
}) {
  const [state, action, pending] = useActionState<AccountState, FormData>(savePhoneAfterSignup, {});
  return (
    <form action={action} className="flex flex-1 flex-col gap-5">
      <span
        aria-hidden
        className="bg-honey-tint text-honey-text inline-flex size-12 items-center justify-center rounded-2xl"
      >
        <ShieldCheck className="size-6" strokeWidth={1.75} />
      </span>
      <div className="flex flex-col gap-1.5">
        <h1 className="font-display text-[26px] leading-tight font-semibold">
          Protect your account
        </h1>
        <p className="text-ink-2 text-[15px]">{PHONE_STEP_WHY}</p>
      </div>
      {/* HIG pass (7 Dec, design.md §9): the Google note only for Google sign-ups, right under
          the why, instead of pinned to the bottom of the page for everyone. */}
      {viaGoogle && (
        <p className="text-ink-2 -mt-2 flex items-start gap-2 text-[13px] leading-snug">
          <Info className="text-ink-3 mt-0.5 size-4 shrink-0" aria-hidden />
          Signed up with Google? You land here too, because Google doesn&apos;t share your number
          with us.
        </p>
      )}
      <input type="hidden" name="next" value={next} />
      <PhoneFields id="after-signup-phone" />
      {state.error && (
        <p role="alert" className="text-danger text-sm">
          {state.error}
        </p>
      )}
      {/* The main action full width where the thumb rests: pinned to the bottom on a phone,
          right under the form on a computer (HIG pass, 7 Dec). */}
      <div className="border-line bg-page sticky bottom-0 -mx-4 mt-auto border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] md:static md:mx-0 md:mt-1 md:border-t-0 md:px-0 md:pb-0">
        <button
          type="submit"
          disabled={pending}
          aria-busy={pending}
          className="bg-honey hover:bg-honey-hover inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-5 text-base font-semibold text-[#17140F] disabled:opacity-60"
        >
          {/* Saving runs into loading Connect, a few seconds: a spinner so it reads as working
              (owner, 11 Dec). */}
          {pending && <LoaderCircle className="size-5 animate-spin" aria-hidden />}
          {pending ? "Saving…" : "Continue"}
        </button>
      </div>
    </form>
  );
}
