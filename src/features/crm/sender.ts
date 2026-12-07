// Sends the CRM queue to HighLevel (jobs route, every minute). Per event: upsert the contact with
// every field, then add the trigger tag; Walter's workflow does the rest. Oldest first per person,
// at least 30 s apart, so his workflow clears the tag before the next one and
// trial_converted always lands before a later canceled.

import * as Sentry from "@sentry/nextjs";
import { GhlError, type GhlClient } from "@/lib/ghl/client";
import { ownerReferralLink } from "@/features/billing";
import {
  CRM_FIELDS_ONLY,
  CRM_MIN_GAP_MS,
  CRM_NOTE_ONLY,
  CRM_EXTRA_TAGS,
  CRM_TRIGGER_TAG,
  firstTouchUtm,
  parseUtmCookie,
  type Utm,
  isCrmEvent,
  referralLinkFields,
  signupReferralFields,
  phoneUpsert,
} from "@/lib/crm";
import type { Json } from "@/lib/supabase/database.types";
import type { ServiceClient } from "@/lib/supabase/service";
import { moveContactEmail } from "./email-move";
import { crmFields, crmReadFields } from "./fields";
import { loadContact, loadSnapshot, type CrmContact } from "./snapshot";

export const CRM_MAX_ATTEMPTS = 6;

export interface CrmSendSummary {
  sent: number;
  retried: number;
  failed: number;
  skipped: number;
  /** HighLevel isn't set up here (no token): the queue waits. */
  notConfigured?: true;
}

type Row = {
  id: string;
  organization_id: string | null;
  user_id: string;
  event: string;
  details: unknown;
  attempts: number;
  created_at: string;
};

/**
 * Sign-up through a friend's link (24 Nov): the code and the referrer's business name, read at
 * send time (the referral is claimed just after the sign-up is queued).
 */
async function signupReferral(
  db: ServiceClient,
  orgId: string | null,
): Promise<Record<string, string>> {
  if (!orgId) return {};
  const { data: ref } = await db
    .from("referrals")
    .select("code, referrer_org_id")
    .eq("referred_org_id", orgId)
    .maybeSingle();
  if (!ref) return {};
  const { data: brand } = await db
    .from("tenants")
    .select("name")
    .eq("organization_id", ref.referrer_org_id)
    .eq("name_pending", false)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return signupReferralFields({ code: ref.code, referrerName: brand?.name ?? null });
}

/**
 * Walter's rule for referral_rewarded: the referrer's and the friend's events for the same
 * referral at least 30 s apart. When the other side went out less than 30 s ago, this one waits.
 */
async function referralGapWait(db: ServiceClient, row: Row, now: Date): Promise<Date | null> {
  const referralId = (row.details as { referral_id?: unknown } | null)?.referral_id;
  if (row.event !== "referral_rewarded" || typeof referralId !== "string") return null;
  const since = new Date(now.getTime() - CRM_MIN_GAP_MS).toISOString();
  const { data } = await db
    .from("crm_events")
    .select("sent_at")
    .eq("event", "referral_rewarded")
    .eq("status", "sent")
    .neq("id", row.id)
    .like("dedupe_key", `referral_rewarded:${referralId}:%`)
    .gt("sent_at", since)
    .order("sent_at", { ascending: false })
    .limit(1);
  const sentAt = data?.[0]?.sent_at;
  return sentAt ? new Date(new Date(sentAt).getTime() + CRM_MIN_GAP_MS) : null;
}

/**
 * The Owner's own referral link (25 Nov), on every event about an Owner: the code is made if
 * missing, for a paying organization only. A Free Owner's is sent empty (HighLevel emails branch
 * on it). Nothing for teammates or a login with no organization.
 */
async function ownerLink(
  db: ServiceClient,
  orgId: string | null,
  userId: string,
): Promise<{ waggle_referral_link?: string }> {
  if (!orgId) return {};
  const { data } = await db
    .from("organization_members")
    .select("role")
    .eq("organization_id", orgId)
    .eq("user_id", userId)
    .maybeSingle();
  if (data?.role !== "owner") return {};
  return referralLinkFields({ owner: true, link: await ownerReferralLink(db, orgId) });
}

/**
 * account_deleted (30 Nov) carries the person's email and name, saved when it was queued: a login
 * that deleted itself is gone by the time this is sent.
 */
function storedContact(row: Row): CrmContact | null {
  if (row.event !== "account_deleted") return null;
  const d = row.details as { contact_email?: unknown; contact_name?: unknown } | null;
  return typeof d?.contact_email === "string" && d.contact_email
    ? {
        email: d.contact_email,
        name: typeof d.contact_name === "string" && d.contact_name ? d.contact_name : null,
      }
    : null;
}

/** The HighLevel contact Waggle last sent this person's events to, if any. */
async function lastContactId(db: ServiceClient, userId: string): Promise<string | null> {
  const { data } = await db
    .from("crm_events")
    .select("ghl_contact_id")
    .eq("user_id", userId)
    .eq("status", "sent")
    .not("ghl_contact_id", "is", null)
    .order("sent_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.ghl_contact_id ?? null;
}

/** A note queued with the event (details.note = { title, body }), if any. */
function noteOf(details: unknown): { title: string; body: string } | null {
  const n = (details as { note?: { title?: unknown; body?: unknown } } | null)?.note;
  return n && typeof n.title === "string" && typeof n.body === "string"
    ? { title: n.title, body: n.body }
    : null;
}

export async function deliverCrmEvents(deps: {
  db: ServiceClient;
  client: GhlClient | null;
  now?: () => Date;
  shouldContinue?: () => boolean;
}): Promise<CrmSendSummary> {
  const { db, client } = deps;
  const out: CrmSendSummary = { sent: 0, retried: 0, failed: 0, skipped: 0 };
  if (!client) return { ...out, notConfigured: true };
  const now = deps.now?.() ?? new Date();

  const columns = "id, organization_id, user_id, event, details, attempts, created_at";
  const dueNow = `next_attempt_at.is.null,next_attempt_at.lte.${now.toISOString()}`;
  const [{ data: due, error }, { data: moves, error: movesError }] = await Promise.all([
    db
      .from("crm_events")
      .select(columns)
      .eq("status", "pending")
      .or(dueNow)
      .order("created_at")
      .limit(200),
    // Email changes waiting to move a contact (30 Nov), due or not.
    db
      .from("crm_events")
      .select("id, organization_id, user_id, event, details, attempts, created_at, next_attempt_at")
      .eq("status", "pending")
      .eq("event", "email_changed")
      .order("created_at")
      .limit(200),
  ]);
  if (error || movesError) {
    throw new Error(`crm: queue lookup failed: ${(error ?? movesError)?.message}`);
  }

  // One event per person per run, their oldest. A pending email change goes first and holds the
  // person's other events until it's done: sent earlier, they would land on a new contact under
  // the new address before the old contact is moved there.
  const firsts = new Map<string, Row>();
  const moving = new Set<string>();
  for (const m of moves ?? []) {
    if (moving.has(m.user_id)) continue;
    moving.add(m.user_id);
    if (!m.next_attempt_at || new Date(m.next_attempt_at) <= now) firsts.set(m.user_id, m);
  }
  for (const r of (due ?? []) as Row[]) {
    if (!firsts.has(r.user_id) && !moving.has(r.user_id)) firsts.set(r.user_id, r);
  }

  for (const row of firsts.values()) {
    if (deps.shouldContinue && !deps.shouldContinue()) break;
    // Walter's 30 s gap: the last event for this person must be done with first.
    const { data: last } = await db
      .from("crm_events")
      .select("sent_at")
      .eq("user_id", row.user_id)
      .eq("status", "sent")
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (last?.sent_at && now.getTime() - new Date(last.sent_at).getTime() < CRM_MIN_GAP_MS) {
      continue;
    }
    const gapUntil = await referralGapWait(db, row, now);
    if (gapUntil) {
      await db
        .from("crm_events")
        .update({ next_attempt_at: gapUntil.toISOString() })
        .eq("id", row.id)
        .eq("status", "pending");
      continue;
    }
    // Claim it, so two runs never send the same row.
    const { data: claimed } = await db
      .from("crm_events")
      .update({ attempts: row.attempts + 1, next_attempt_at: null })
      .eq("id", row.id)
      .eq("status", "pending")
      .eq("attempts", row.attempts)
      .select("id");
    if (!claimed?.length) continue;

    try {
      if (!isCrmEvent(row.event)) throw new GhlError(`unknown event ${row.event}`, 400);
      const contact = (await loadContact(db, row.user_id)) ?? storedContact(row);
      if (!contact) {
        await db
          .from("crm_events")
          .update({ status: "skipped", last_error: "no email for this login" })
          .eq("id", row.id);
        out.skipped += 1;
        continue;
      }
      const note = noteOf(row.details);
      // The mobile number and texting choice ride along (2 Dec; phoneUpsert says when SMS is set).
      const ph = phoneUpsert(contact.phone, { name: row.event, details: row.details });
      let contactId: string;
      if (CRM_NOTE_ONLY.has(row.event)) {
        // A note only (feedback, page ratings): the contact by email, no fields, no tag.
        ({ contactId } = await client.upsertContact({
          email: contact.email,
          name: contact.name,
          fields: {},
        }));
      } else if (row.event === "phone_saved") {
        // A number or texting choice changed after sign-up (2 Dec): fields only, anyone.
        if (!ph.phone) {
          await db
            .from("crm_events")
            .update({ status: "skipped", last_error: "no phone" })
            .eq("id", row.id);
          out.skipped += 1;
          continue;
        }
        ({ contactId } = await client.upsertContact({
          email: contact.email,
          name: contact.name,
          fields: ph.fields,
          phone: ph.phone,
          smsDnd: ph.smsDnd,
        }));
      } else if (row.event === "read_answers") {
        // The reading questions (quiet accounts, 4 Dec): their fields only, no trigger tag, so a
        // tap never starts a workflow.
        ({ contactId } = await client.upsertContact({
          email: contact.email,
          name: contact.name,
          fields: crmReadFields(row.details),
        }));
      } else if (CRM_FIELDS_ONLY.has(row.event)) {
        // Fields only (the referral link): no trigger tag, so no workflow runs.
        const fields = await ownerLink(db, row.organization_id, row.user_id);
        if (!Object.keys(fields).length) {
          await db
            .from("crm_events")
            .update({ status: "skipped", last_error: "not an Owner" })
            .eq("id", row.id);
          out.skipped += 1;
          continue;
        }
        ({ contactId } = await client.upsertContact({
          email: contact.email,
          name: contact.name,
          fields,
        }));
      } else {
        // email_changed: the contact moves to the new address first, never a second contact.
        if (row.event === "email_changed") {
          const oldEmail = (row.details as { old_email?: unknown } | null)?.old_email;
          await moveContactEmail(client, {
            knownId: await lastContactId(db, row.user_id),
            oldEmail: typeof oldEmail === "string" ? oldEmail : "",
            newEmail: contact.email,
          });
        }
        const snapshot = await loadSnapshot(db, { ...row, event: row.event }, now);
        // Sign-up also carries the first campaign, never over one the contact already has.
        const raw = (row.details as { utm?: unknown } | null)?.utm;
        const visit: Utm | null = parseUtmCookie(typeof raw === "string" ? raw : null);
        const utm = visit ? firstTouchUtm(visit, await client.contactFields(contact.email)) : {};
        // A friend's link: its code and who sent them, always (the link is what brought them).
        const referral =
          row.event === "signed_up" ? await signupReferral(db, row.organization_id) : {};
        const link = await ownerLink(db, row.organization_id, row.user_id);
        ({ contactId } = await client.upsertContact({
          email: contact.email,
          name: contact.name,
          companyName: snapshot.business || null,
          fields: {
            ...crmFields(snapshot),
            ...(utm as Record<string, string>),
            ...referral,
            ...link,
            ...ph.fields,
          },
          phone: ph.phone,
          smsDnd: ph.smsDnd,
        }));
        const extra = CRM_EXTRA_TAGS[row.event];
        await client.addTags(contactId, extra ? [CRM_TRIGGER_TAG, extra] : [CRM_TRIGGER_TAG]);
      }
      if (note) await client.addNote(contactId, note);
      // A deleted login's email and name were kept only to reach HighLevel: dropped once sent.
      const scrub = storedContact(row)
        ? {
            details: Object.fromEntries(
              Object.entries((row.details ?? {}) as Record<string, Json>).filter(
                ([k]) => k !== "contact_email" && k !== "contact_name",
              ),
            ),
          }
        : {};
      await db
        .from("crm_events")
        .update({
          status: "sent",
          sent_at: now.toISOString(),
          ghl_contact_id: contactId,
          last_error: null,
          ...scrub,
        })
        .eq("id", row.id);
      out.sent += 1;
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      const attempts = row.attempts + 1;
      const limited = err instanceof GhlError && err.status === 429;
      const permanent =
        err instanceof GhlError && err.status >= 400 && err.status < 500 && !limited;
      if (permanent || attempts >= CRM_MAX_ATTEMPTS) {
        await db
          .from("crm_events")
          .update({ status: "failed", last_error: message })
          .eq("id", row.id);
        Sentry.captureException(err, { extra: { crmEventId: row.id, event: row.event } });
        out.failed += 1;
      } else {
        const wait = limited && err.retryAfterMs ? err.retryAfterMs : 2 ** attempts * 60_000;
        await db
          .from("crm_events")
          .update({
            last_error: message,
            next_attempt_at: new Date(now.getTime() + wait).toISOString(),
          })
          .eq("id", row.id);
        out.retried += 1;
      }
      // Rate limited: everything else waits too.
      if (limited) break;
    }
  }
  return out;
}
