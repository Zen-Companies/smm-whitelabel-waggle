// Mobile number and SMS consent to HighLevel (board "Mobile number and SMS consent", approved
// 2 Dec). Pure. HighLevel's Upsert Contact takes `phone` and per-channel `dndSettings`
// (sms.status active = no texts, inactive = texts allowed); checked against its API 2 Dec.

export interface ContactPhone {
  e164: string;
  smsConsent: boolean;
  consentAt: string | null;
  source: string | null;
}

export interface PhoneUpsert {
  phone: string | null;
  smsDnd: { status: "active" | "inactive"; message?: string } | null;
  fields: Record<string, string>;
}

const NO_CONSENT = "No SMS consent at sign-up";

/**
 * Pure: what a contact update carries for the phone. No number: nothing. No consent: SMS
 * blocked, on every update (never textable by mistake). Consent: SMS allowed only on the update
 * sent right after they ticked the box (`phone_saved` with consent_changed); other updates leave
 * HighLevel's setting alone, so a STOP replied to a text is never undone by Waggle.
 */
export function phoneUpsert(
  phone: ContactPhone | null | undefined,
  event: { name: string; details: unknown },
): PhoneUpsert {
  if (!phone) return { phone: null, smsDnd: null, fields: {} };
  const d = (event.details ?? {}) as { consent_changed?: unknown };
  const justAgreed = event.name === "phone_saved" && d.consent_changed === true;
  return {
    phone: phone.e164,
    smsDnd: !phone.smsConsent
      ? { status: "active", message: NO_CONSENT }
      : justAgreed
        ? { status: "inactive" }
        : null,
    fields: {
      waggle_sms_consent: phone.smsConsent
        ? ["yes", phone.consentAt, phone.source].filter(Boolean).join(" · ")
        : "no",
    },
  };
}
