import "server-only";
import { queueCrmEvent, queueQuietly } from "@/lib/crm";
import { SMS_CONSENT_TEXT, SMS_CONSENT_VERSION, type SmsConsentSource } from "@/lib/phone";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";

// Mobile number at sign-up (board "Mobile number and SMS consent", approved 2 Dec): saving it,
// the proof of consent, and HighLevel. Server only (service role); callers check who's asking.

/** New sign-ups from here on give a number; people from before aren't asked (2 Dec). */
export const PHONE_REQUIRED_SINCE = new Date("2026-12-02T00:00:00Z");

export interface UserPhone {
  phone: string;
  country: string | null;
  smsConsent: boolean;
  smsConsentAt: string | null;
  smsConsentSource: string | null;
}

export async function loadUserPhone(db: ServiceClient, userId: string): Promise<UserPhone | null> {
  const { data } = await db
    .from("user_contact")
    .select("phone, country, sms_consent, sms_consent_at, sms_consent_source")
    .eq("user_id", userId)
    .maybeSingle();
  return data
    ? {
        phone: data.phone,
        country: data.country,
        smsConsent: data.sms_consent,
        smsConsentAt: data.sms_consent_at,
        smsConsentSource: data.sms_consent_source,
      }
    : null;
}

/** Pure: someone who signed up since the cutover and hasn't given a number yet. */
export function phoneMissing(input: { createdAt: string | null | undefined; hasPhone: boolean }) {
  if (input.hasPhone || !input.createdAt) return false;
  return new Date(input.createdAt) >= PHONE_REQUIRED_SINCE;
}

/**
 * Saves the number and texting choice, keeps the change as proof (wording and version), and
 * sends it to HighLevel (phone_saved: phone, SMS allowed or blocked, waggle_sms_consent). An
 * unchanged save does nothing.
 */
export async function saveUserPhone(
  db: ServiceClient,
  input: {
    userId: string;
    orgId: string | null;
    phone: string;
    country: string | null;
    smsConsent: boolean;
    source: SmsConsentSource;
  },
  now: Date = new Date(),
): Promise<{ changed: boolean }> {
  const before = await loadUserPhone(db, input.userId);
  if (before && before.phone === input.phone && before.smsConsent === input.smsConsent) {
    return { changed: false };
  }
  const consentChanged = !before || before.smsConsent !== input.smsConsent;
  const { error } = await db.from("user_contact").upsert({
    user_id: input.userId,
    phone: input.phone,
    country: input.country,
    sms_consent: input.smsConsent,
    sms_consent_at: input.smsConsent
      ? consentChanged
        ? now.toISOString()
        : (before?.smsConsentAt ?? now.toISOString())
      : null,
    sms_consent_source: consentChanged ? input.source : (before?.smsConsentSource ?? input.source),
    sms_consent_version: SMS_CONSENT_VERSION,
    updated_at: now.toISOString(),
  });
  if (error) throw new Error(`saving the phone failed: ${error.message}`);
  const { data: change, error: logError } = await db
    .from("user_contact_changes")
    .insert({
      user_id: input.userId,
      phone: input.phone,
      sms_consent: input.smsConsent,
      source: input.source,
      consent_version: SMS_CONSENT_VERSION,
      consent_text: SMS_CONSENT_TEXT,
      at: now.toISOString(),
    })
    .select("id")
    .single();
  if (logError) throw new Error(`saving the consent proof failed: ${logError.message}`);
  await queueQuietly(() =>
    queueCrmEvent(db, {
      event: "phone_saved",
      userId: input.userId,
      orgId: input.orgId,
      dedupeKey: `phone_saved:${change.id}`,
      details: { consent_changed: consentChanged && input.smsConsent, source: input.source },
    }),
  );
  return { changed: true };
}

/** Whether this login belongs to a business yet (an organization alone isn't one). */
export async function hasBusiness(db: ServiceClient, userId: string): Promise<boolean> {
  const { count, error } = await db
    .from("tenant_members")
    .select("tenant_id", { count: "exact", head: true })
    .eq("user_id", userId);
  // Unknown: keep the page asked for, as before.
  if (error) return true;
  return (count ?? 0) > 0;
}

/**
 * The app and setup layouts (approved 2 Dec): someone who signed up since the cutover and hasn't
 * given a number goes to /phone first (step 2 for every new sign-up since 5 Dec), then
 * back to the page they asked for. Staff pages are never held.
 */
export async function requirePhone(input: {
  userId: string;
  createdAt: string | null | undefined;
  path: string;
}): Promise<string | null> {
  if (/^\/(phone|admin)(\/|$|\?)/.test(input.path)) return null;
  if (input.createdAt && new Date(input.createdAt) < PHONE_REQUIRED_SINCE) return null;
  const phone = await loadUserPhone(getServiceClient(), input.userId);
  return phoneMissing({ createdAt: input.createdAt, hasPhone: !!phone })
    ? `/phone?next=${encodeURIComponent(input.path || "/connect")}`
    : null;
}
