"use client";

import { useActionState } from "react";
import { Info, Smartphone } from "lucide-react";
import { savePhoneAfterSignup, type AccountState } from "./actions";
import { PhoneFields } from "./phone-fields";
import { PHONE_STEP_WHY } from "@/lib/phone";

/**
 * "Where should we text you?", step 2 for every new owner (Walter's Phone screen, combined
 * onboarding approved 5 Dec): the number and the texting consent only, no code for now. Saved as
 * before (the consent proof and HighLevel's phone_saved), then Connect.
 */
export function PhoneScreenForm({ next }: { firstName?: string; next: string }) {
  const [state, action, pending] = useActionState<AccountState, FormData>(savePhoneAfterSignup, {});
  return (
    <form action={action} className="flex flex-1 flex-col gap-5">
      <span
        aria-hidden
        className="bg-honey-tint text-honey-text inline-flex size-12 items-center justify-center rounded-2xl"
      >
        <Smartphone className="size-6" strokeWidth={1.75} />
      </span>
      <div className="flex flex-col gap-1.5">
        <h1 className="font-display text-[26px] leading-tight font-semibold">
          Where should we text you?
        </h1>
        <p className="text-ink-2 text-[15px]">{PHONE_STEP_WHY}</p>
      </div>
      <input type="hidden" name="next" value={next} />
      <PhoneFields id="after-signup-phone" />
      {state.error && (
        <p role="alert" className="text-danger text-sm">
          {state.error}
        </p>
      )}
      <p className="border-line bg-surface text-ink-2 mt-auto flex items-start gap-2.5 rounded-xl border p-3 text-[13px] leading-snug">
        <Info className="text-ink-3 mt-0.5 size-4 shrink-0" aria-hidden />
        Signed up with Google? You land here too, because Google doesn&apos;t share your number
        with us.
      </p>
      <div className="border-line bg-page sticky bottom-0 -mx-4 flex justify-end border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        <button
          type="submit"
          disabled={pending}
          className="bg-honey hover:bg-honey-hover inline-flex min-h-11 items-center justify-center rounded-xl px-5 text-sm font-semibold text-[#17140F] disabled:opacity-60"
        >
          {pending ? "Saving…" : "Continue"}
        </button>
      </div>
    </form>
  );
}
