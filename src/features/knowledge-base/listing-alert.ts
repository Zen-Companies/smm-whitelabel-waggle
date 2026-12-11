import * as Sentry from "@sentry/nextjs";
import { brandedEmail, paragraph } from "@/lib/email/frame";
import { getMailer, logMailer, type Mailer } from "@/lib/email/mailer";
import { PlacesError, type PlacesTrouble } from "@/lib/places/types";
import type { Json } from "@/lib/supabase/database.types";
import type { ServiceClient } from "@/lib/supabase/service";

// Know the business faster, silent failures (owner, 11 Dec): a wrong Google key, a quota hit or
// the daily cap skipped searches and nobody knew. Staff get one alert per kind per day, the way
// a Zernio pause is told (features/alerts/platform.ts): a Sentry message and an email to
// OPERATOR_ALERT_EMAIL (logged when it isn't set). No business, owner or customer data in it.

const KEY = "places_alerts";

export interface PlacesAlertDeps {
  db: ServiceClient;
  mailer?: Mailer;
  operatorEmail?: string;
  now?: Date;
}

/** The day an alert is for (UTC), "2026-12-11". */
export const alertDay = (now: Date) => now.toISOString().slice(0, 10);

/** Pure: whether this kind was already told today (state: kind → last day told). */
export function alertDue(state: unknown, trouble: PlacesTrouble, day: string): boolean {
  const told =
    state && typeof state === "object" ? (state as Record<string, unknown>)[trouble] : null;
  return told !== day;
}

const WHAT: Record<PlacesTrouble, { title: string; lines: string[] }> = {
  auth: {
    title: "Google Places key refused",
    lines: [
      "Google refused the Places API key (401/403 or an invalid key), so Waggle's Google listing searches are being skipped.",
      "Fix: check GOOGLE_PLACES_API_KEY, that the Places API (New) is enabled for it, and that billing is on in Google Cloud.",
    ],
  },
  quota: {
    title: "Google Places quota hit",
    lines: [
      "Google answered 429 (rate quota) to a Places call, so a Google listing search was skipped.",
      "Fix: check the Places API quotas in Google Cloud (requests per minute).",
    ],
  },
  daily_cap: {
    title: "Google Places daily cap reached",
    lines: [
      "The Google Cloud project's daily Places limit is reached, so Google listing searches are skipped until it resets.",
      "Fix: raise the per-day quota in Google Cloud if this keeps happening.",
    ],
  },
};

/**
 * Tells staff about a Places failure that needs them, once per kind per day. Other errors (a
 * 5xx, a timeout, not a PlacesError) do nothing. Never throws: the search's own failure path
 * goes on either way.
 */
export async function alertPlacesTrouble(deps: PlacesAlertDeps, err: unknown): Promise<boolean> {
  if (!(err instanceof PlacesError) || !err.trouble) return false;
  const trouble = err.trouble;
  const now = deps.now ?? new Date();
  const day = alertDay(now);
  try {
    const { data } = await deps.db
      .from("platform_state")
      .select("value")
      .eq("key", KEY)
      .maybeSingle();
    if (!alertDue(data?.value, trouble, day)) return false;
    const value = { ...((data?.value as Record<string, Json> | null) ?? {}), [trouble]: day };
    const { error } = await deps.db
      .from("platform_state")
      .upsert({ key: KEY, value, updated_at: now.toISOString() });
    if (error) throw new Error(`platform_state write failed: ${error.message}`);

    Sentry.captureMessage(`Google Places: ${trouble}`, {
      level: "error",
      extra: { trouble, status: err.status },
    });
    const operatorEmail = deps.operatorEmail ?? process.env.OPERATOR_ALERT_EMAIL;
    const mailer = operatorEmail ? (deps.mailer ?? getMailer()) : logMailer;
    const { title, lines } = WHAT[trouble];
    const text = [
      ...lines,
      `Status ${err.status ?? "none"}, ${day} (UTC). One alert per day.`,
    ].join("\n");
    await mailer.send({
      to: operatorEmail ? [operatorEmail] : [],
      subject: `Operator: ${title}`,
      text,
      html: brandedEmail({
        eyebrow: { text: "Staff", tone: "needs" },
        title,
        bodyHtml: text
          .split("\n")
          .map((l) => paragraph(l))
          .join(""),
        because: "Waggle's operator",
      }),
      // Two runs on the same day send one email.
      idempotencyKey: `google-places-${trouble}-${day}`,
    });
    return true;
  } catch (alertErr) {
    Sentry.captureException(alertErr, { extra: { step: "places_alert", trouble } });
    return false;
  }
}
