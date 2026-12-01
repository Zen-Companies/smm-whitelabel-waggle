"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { savePhoneAfterSignup, type AccountState } from "./actions";
import { PhoneFields } from "./phone-fields";
import { PHONE_WHY_LONG } from "@/lib/phone";

/**
 * "Where should we text you?": the mobile number after Google sign-up, then Connect (approved
 * 2 Dec; wording from the agreed Dec 1 flow).
 */
export function PhoneScreenForm({ next }: { firstName?: string; next: string }) {
  const [state, action, pending] = useActionState<AccountState, FormData>(savePhoneAfterSignup, {});
  return (
    <form action={action} className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[26px] leading-tight font-semibold">
          Where should we text you?
        </h1>
        <p className="text-ink-2 text-[15px]">{PHONE_WHY_LONG}</p>
      </div>
      <input type="hidden" name="next" value={next} />
      <PhoneFields id="after-google-phone" />
      {state.error && (
        <p role="alert" className="text-danger text-sm">
          {state.error}
        </p>
      )}
      <Button type="submit" variant="primary" disabled={pending} className="w-full">
        {pending ? "Saving…" : "Continue"}
      </Button>
    </form>
  );
}
