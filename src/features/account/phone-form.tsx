"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { updatePhone, type AccountState } from "./actions";
import { PhoneFields } from "./phone-fields";

/** Profile → Mobile number and texting (approved 2 Dec): each change goes to HighLevel. */
export function PhoneForm({
  phone,
  country,
  smsConsent,
  consentLine,
}: {
  phone: string;
  country: string | null;
  smsConsent: boolean;
  /** "Turned on 2 Dec at sign-up", or null. */
  consentLine: string | null;
}) {
  const [state, action, pending] = useActionState<AccountState, FormData>(updatePhone, {});
  return (
    <form action={action} className="border-line flex flex-col gap-3 border-t pt-4">
      <PhoneFields
        id="account-phone"
        defaultPhone={phone}
        defaultCountry={country ?? undefined}
        defaultConsent={smsConsent}
        consentLabel="Text me about my account, tips and offers from Waggle. Msg frequency varies. Msg & data rates may apply."
      />
      <p className="text-ink-3 text-xs">
        {consentLine ? `${consentLine}. ` : ""}Reply STOP to any text from Waggle to stop them too.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        {state.error && (
          <span role="alert" className="text-danger text-sm">
            {state.error}
          </span>
        )}
        {state.saved && !state.error && (
          <span role="status" className="text-success text-sm">
            Saved
          </span>
        )}
      </div>
    </form>
  );
}
