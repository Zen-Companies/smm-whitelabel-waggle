// The CRM contract (Walter's "Waggle GHL Tags" page, API path, 18 Nov). Change events and fields
// HERE: everything else reads this file. Pure, no I/O.

/** Every event Waggle sends, and what starts it in the app. */
export const CRM_EVENTS = {
  signed_up:
    "A new login (no plan yet): fields + first-touch UTMs, waggle-app-event and waggle-signup",
  feedback: "Send feedback (a note on the contact only: no fields, no tag)",
  page_rating: "A page rating, or its reason (a note on the contact only)",
  trial_started: "Stripe: a subscription starts with a trial",
  account_connected: "The organization's first social account is connected",
  first_reply_approved:
    "The organization's first approved Waggle draft (the step most likely to lead to paying, 19 Nov)",
  business_info_saved: "A business profile is saved for the first time",
  trial_converted: "Stripe: the first payment goes through (trial over, or no trial)",
  plan_changed: "Stripe: the subscription moves to another plan",
  payment_failed:
    "Stripe: a payment fails (subscription becomes past due); waggle_pay_link is the unpaid invoice's own pay page (Stripe's failed-payment emails are off: this is the only one)",
  payment_recovered: "Stripe: a past-due subscription is paid",
  canceled: "Stripe: the owner cancels (details.after_paying says which email)",
  trial_expired: "Stripe: the subscription ends without ever being paid",
  inactive: "Daily check: no visit for 2 days",
  app_active: "The first visit after `inactive`",
  usage_80: "AI replies reach 80% of the month's allowance",
  usage_100: "AI replies reach 100%",
  account_limit: "A connect is blocked: the plan's accounts are all in use",
  referral_rewarded:
    "Give a month, get a month (24 Nov): this person's free month was applied in Stripe. The friend at their checkout (the 30-day trial starts), the referrer when the credit lands after the friend's first payment (or banked months start their first trial). Once per person per referral",
  referral_link:
    "The Owner's referral link (25 Nov): fields only (waggle_referral_link), no trigger tag, no workflow. Once per code per Owner, when the code is made or first shown",
  connect_failed:
    "A connect failed, came back with no account, or was abandoned (no return in 5 minutes; 18 Dec, 2 hours before); once per brand + platform per 6 h. `stuck` (8 Dec): 2+ unfinished tries on the platform in 7 days, its own 6 h gap",
  connect_nudge:
    "A new owner left without connecting (15 Dec): 1 h after sign-up with no try, or their try was abandoned or failed, and nothing connected since. Once per owner. waggle_connect_nudge says why (never_tried / abandoned / failed), waggle_connect_platform which platform (blank when never tried). Walter's workflow sends the email and SMS",
  email_changed:
    "A login's email actually changed (after its confirmation link, or changed by our team): the HighLevel contact is moved to the new address first (no new contact), then fields + waggle_old_email. Queued by the database, once per change",
  cancel_undone:
    "The owner keeps the plan before a pending cancel ends (Choose a plan in the app, or Don't cancel / renew in Stripe's portal). Once per undo; waggle_ends_on is blank",
  phone_saved:
    "A mobile number was added or changed, or the texting choice changed, after sign-up (the screen after Google, Settings → Account): fields only (phone, SMS Do Not Disturb, waggle_sms_consent), no trigger tag, no workflow (2 Dec)",
  scan_empty:
    "The 30-day read of a newly connected platform found nothing to answer (no comments, no DMs that can still be answered): details.platform, details.missed (DMs too old to answer). Once per read (3 Dec)",
  checkout_abandoned:
    "A plan checkout was opened and left until Stripe expired it (24 hours, no card): details.free_month. Once per checkout (3 Dec)",
  read_answers:
    "Worker Bee's 3 questions while the 30-day read runs (4 Dec): each answer, skip or guess as it's saved, with the path picked after the read. Fields only (waggle_read_*), no trigger tag, no workflow. Once per question and answer",
  business_request:
    "Talk to us on the plan page's Business row (5 Dec): the business's name, how many locations and the best way to reach them, with the owner's note, as a note on the contact. A full event (fields + trigger tag) so Walter's team sees it. Once per request",
  account_deleted:
    "The account is going away: the owner closes the organization, our team offboards its last business, or a login deletes itself. Fields + waggle_deleted_on (when the data is fully removed). Sent even after the login or organization is gone",
} as const;

export type CrmEvent = keyof typeof CRM_EVENTS;
export const isCrmEvent = (v: unknown): v is CrmEvent =>
  typeof v === "string" && Object.hasOwn(CRM_EVENTS, v);

/** Events that only add a note to the contact: no fields, no trigger tag, no workflow. */
export const CRM_NOTE_ONLY: ReadonlySet<CrmEvent> = new Set<CrmEvent>(["feedback", "page_rating"]);

/** Events that only write contact fields (no trigger tag, no workflow, no note). */
export const CRM_FIELDS_ONLY: ReadonlySet<CrmEvent> = new Set<CrmEvent>([
  "referral_link",
  "phone_saved",
  "read_answers",
]);

/** Extra tags an event adds next to the trigger tag (18 Nov: Walter's workflow starts on the trigger). */
export const CRM_EXTRA_TAGS: Partial<Record<CrmEvent, string>> = { signed_up: "waggle-signup" };

/** HighLevel's workflow starts on this tag, reads `waggle_event`, tags the contact, clears it. */
export const CRM_TRIGGER_TAG = "waggle-app-event";

/**
 * The contact fields sent on EVERY event (Walter's rule: always every field, never empty
 * founding). Keys are HighLevel's, without the `contact.` prefix.
 */
export const CRM_FIELDS = [
  "waggle_event",
  "waggle_event_at",
  "waggle_plan",
  "waggle_from_plan",
  "waggle_founding",
  // The trial's end (25 Nov, Walter's own reminder): "December 24" (US Eastern) and the ISO time.
  "waggle_trial_ends",
  "waggle_trial_ends_at",
  "waggle_ends_on",
  "waggle_platform",
  "waggle_accounts_connected",
  "waggle_days_inactive",
  "waggle_replies_used",
  "waggle_reply_limit",
  "waggle_resets_on",
  "waggle_business",
  // Walter's GHL referral campaign (24 Nov): filled on referral_rewarded, blank otherwise.
  "waggle_referral_role",
  "waggle_referral_with",
  "waggle_referral_ends",
  // payment_failed only (30 Nov), blank otherwise: Stripe's hosted page for the unpaid invoice
  // (pay with a new card, no sign-in), else https://app.gowaggle.ai/plan.
  "waggle_pay_link",
] as const;
export type CrmField = (typeof CRM_FIELDS)[number];

/**
 * Sent on every event about an Owner (25 Nov): their own referral link,
 * https://app.gowaggle.ai/signup?ref=<code>. Never for teammates.
 */
export const CRM_OWNER_FIELDS = ["waggle_referral_link"] as const;
export type CrmOwnerField = (typeof CRM_OWNER_FIELDS)[number];

/**
 * Sent with `connect_failed` only (Fix 1, 24 Nov), next to every field above. Walter creates them
 * in HighLevel: platform id; Zernio's error code, or no_account / abandoned; yes / no / unknown;
 * yes / no (the page was open inside Instagram's, Facebook's or TikTok's own browser).
 */
export const CRM_CONNECT_FIELDS = [
  "waggle_connect_platform",
  "waggle_connect_error",
  "waggle_connect_fixable",
  "waggle_connect_in_app",
  // connect_nudge only (15 Dec): never_tried / abandoned / failed.
  "waggle_connect_nudge",
] as const;
export type CrmConnectField = (typeof CRM_CONNECT_FIELDS)[number];

/**
 * Sent with one event each (30 Nov), next to every field above; Walter creates them in HighLevel.
 * `waggle_old_email`: the address before, on `email_changed` only. `waggle_deleted_on`: the day
 * the data is fully removed (YYYY-MM-DD; the 3-month purge, or the same day when nothing is
 * kept), on `account_deleted` only.
 */
export const CRM_ACCOUNT_FIELDS = ["waggle_old_email", "waggle_deleted_on"] as const;
export type CrmAccountField = (typeof CRM_ACCOUNT_FIELDS)[number];

/**
 * Sent with `read_answers` only (quiet accounts, 4 Dec), next to every field above; Walter creates
 * them in HighLevel. want: engagement / brand / replies; want_state: answered / skipped / guessed;
 * often: rarely / weekly / most_days; reach: know_us / nearby / online; path: busy / quiet / new
 * (blank until the read is done). Blank when not answered.
 */
export const CRM_READ_FIELDS = [
  "waggle_read_want",
  "waggle_read_want_state",
  "waggle_read_often",
  "waggle_read_reach",
  "waggle_read_path",
] as const;
export type CrmReadField = (typeof CRM_READ_FIELDS)[number];

/** Two events for the same person at least this far apart (the workflow clears the tag first). */
export const CRM_MIN_GAP_MS = 30_000;

/** Days without a visit before `inactive`. */
export const CRM_INACTIVE_AFTER_DAYS = 2;
