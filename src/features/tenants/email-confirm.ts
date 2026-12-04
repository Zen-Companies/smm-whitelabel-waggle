import "server-only";
import { getMailer, type Mailer } from "@/lib/email/mailer";
import {
  createConfirmOpenLink,
  hashConfirmToken,
  newConfirmToken,
} from "@/lib/email/confirmations";
import { brandedEmail, honeyButton, paragraph } from "@/lib/email/frame";
import type { ServiceClient } from "@/lib/supabase/service";

// Confirm later (hotfix, approved 21 Nov, canvas "Sign up without waiting for the email"): the
// email Waggle sends after an email signup, "Send again", and opening the link.

/** "Send again" works once a minute. */
export const RESEND_AFTER_MS = 60 * 1000;

/** Pure: the confirm email. */
export function confirmEmail(input: { name: string | null; link: string }): {
  subject: string;
  text: string;
  html: string;
} {
  const hi = input.name ? `Hi ${input.name.split(" ")[0]},` : "Hi,";
  const lead = "Tap the button to confirm this is your email. You can keep using Waggle meanwhile.";
  const why = "Until it's confirmed, team invites and Waggle's emails to you wait.";
  const fine = "Didn't sign up for Waggle? Ignore this email.";
  return {
    subject: "Confirm your email for Waggle",
    text: [hi, "", lead, why, "", `Confirm my email: ${input.link}`, "", fine].join("\n"),
    html: brandedEmail({
      eyebrow: { text: "One quick thing", tone: "honey" },
      title: "Confirm your email",
      bodyHtml:
        paragraph(`${hi} ${lead}`) +
        paragraph(why) +
        `<div style="margin:0 0 16px">${honeyButton(input.link, "Confirm my email")}</div>` +
        paragraph(fine, { muted: true }),
      because: "signed up for Waggle",
      preheader: lead,
    }),
  };
}

/** Stores a new link for this person and emails it (signup, "Send again", a changed email). */
export async function sendEmailConfirmation(
  db: ServiceClient,
  user: { id: string; email: string; name: string | null },
): Promise<void> {
  const { token, hash } = newConfirmToken();
  const { error } = await db.from("email_confirmations").upsert({
    user_id: user.id,
    email: user.email,
    token_hash: hash,
    sent_at: new Date().toISOString(),
    confirmed_at: null,
  });
  if (error) throw new Error(`email confirmation save failed: ${error.message}`);
  const link = `${process.env.APP_URL ?? ""}/auth/email-confirmed?token=${encodeURIComponent(token)}`;
  await getMailer().send({
    ...confirmEmail({ name: user.name, link }),
    to: [user.email],
    idempotencyKey: `email-confirm-${hash.slice(0, 24)}`,
  });
}

/** A held-alert reminder goes out at most once a day per person (1 Dec). */
export const CONFIRM_REMINDER_EVERY_MS = 24 * 60 * 60 * 1000;

/**
 * Pure: the reminder when messages wait for someone whose email isn't confirmed yet (P0 "owner
 * alerts", 1 Dec). Only the business name and a count, never a customer's words: the address
 * isn't proven to be theirs yet. The same address already got the sign-up confirm email.
 */
export function confirmReminderEmail(input: {
  name: string | null;
  businessName: string;
  waiting: number;
  link: string;
}): { subject: string; text: string; html: string } {
  const hi = input.name ? `Hi ${input.name.split(" ")[0]},` : "Hi,";
  const what =
    input.waiting === 1
      ? `A message for ${input.businessName} needs you.`
      : `${input.waiting} messages for ${input.businessName} need you.`;
  const lead = `${what} Confirm your email and Waggle will tell you about them here.`;
  const fine = "Didn't sign up for Waggle? Ignore this email.";
  return {
    subject: `Confirm your email to see what needs you at ${input.businessName}`,
    text: [hi, "", lead, "", `Confirm my email: ${input.link}`, "", fine].join("\n"),
    html: brandedEmail({
      eyebrow: { text: "Messages are waiting", tone: "honey" },
      title: "Confirm your email",
      bodyHtml:
        paragraph(`${hi} ${lead}`) +
        `<div style="margin:0 0 16px">${honeyButton(input.link, "Confirm my email")}</div>` +
        paragraph(fine, { muted: true }),
      because: "signed up for Waggle",
      preheader: what,
    }),
  };
}

/**
 * Messages wait for someone who hasn't confirmed: a fresh confirm link with the count, at most
 * once a day (the last link sent counts). Returns whether it went out. The old link stops working.
 */
export async function sendConfirmReminder(
  db: ServiceClient,
  user: { id: string; name: string | null },
  info: { businessName: string; waiting: number },
  now: Date,
): Promise<boolean> {
  const { data: row } = await db
    .from("email_confirmations")
    .select("email, sent_at, confirmed_at")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!row || row.confirmed_at || !row.email) return false;
  if (row.sent_at && now.getTime() - new Date(row.sent_at).getTime() < CONFIRM_REMINDER_EVERY_MS)
    return false;
  const { token, hash } = newConfirmToken();
  const { error } = await db
    .from("email_confirmations")
    .update({ token_hash: hash, sent_at: now.toISOString() })
    .eq("user_id", user.id)
    .is("confirmed_at", null);
  if (error) throw new Error(`email confirmation save failed: ${error.message}`);
  const link = `${process.env.APP_URL ?? ""}/auth/email-confirmed?token=${encodeURIComponent(token)}`;
  await getMailer().send({
    ...confirmReminderEmail({ name: user.name, ...info, link }),
    to: [row.email],
    idempotencyKey: `email-confirm-reminder-${hash.slice(0, 24)}`,
  });
  return true;
}

/** Whether this person still has to confirm, and the address the link went to. */
export async function emailConfirmState(
  db: ServiceClient,
  userId: string,
): Promise<{ pending: boolean; email: string | null; sentAt: string | null }> {
  const { data } = await db
    .from("email_confirmations")
    .select("email, sent_at, confirmed_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (!data || data.confirmed_at) return { pending: false, email: null, sentAt: null };
  return { pending: true, email: data.email, sentAt: data.sent_at };
}

/**
 * Opening the link: confirms when the token is current. Works without being signed in. The token
 * is the sign-up link's (email_confirmations, the latest one sent) or a confirm-and-open link's
 * (email_confirm_links, onboarding fix 1: not expired, and only for the address it went to).
 */
export async function confirmEmailToken(
  db: ServiceClient,
  token: string,
  at?: Date,
): Promise<"confirmed" | "already" | "invalid"> {
  if (!token || token.length > 200) return "invalid";
  const hash = hashConfirmToken(token);
  const { data } = await db
    .from("email_confirmations")
    .select("user_id, confirmed_at")
    .eq("token_hash", hash)
    .maybeSingle();
  // After the first read: the page renders at request time by then (cacheComponents).
  const now = at ?? new Date();
  let userId: string;
  if (data) {
    if (data.confirmed_at) return "already";
    userId = data.user_id;
  } else {
    const { data: link } = await db
      .from("email_confirm_links")
      .select("user_id, email, expires_at")
      .eq("token_hash", hash)
      .maybeSingle();
    if (!link || Date.parse(link.expires_at) <= now.getTime()) return "invalid";
    const { data: row } = await db
      .from("email_confirmations")
      .select("email, confirmed_at")
      .eq("user_id", link.user_id)
      .maybeSingle();
    // No row: confirmed already (Google, before the hotfix).
    if (!row || row.confirmed_at) return "already";
    // The address changed since: this link proves the old one only.
    if (row.email.trim().toLowerCase() !== link.email.trim().toLowerCase()) return "invalid";
    userId = link.user_id;
  }
  const { error } = await db
    .from("email_confirmations")
    .update({ confirmed_at: now.toISOString() })
    .eq("user_id", userId)
    .is("confirmed_at", null);
  if (error) throw new Error(`email confirm failed: ${error.message}`);
  return "confirmed";
}

/**
 * Pure: the first "a message needs you" email to someone who hasn't confirmed (onboarding fix 1).
 * Its button confirms the address and opens the message. Only the business name and a count,
 * never a customer's words: the address isn't proven to be theirs until they tap.
 */
export function firstAlertEmail(input: {
  name: string | null;
  businessName: string;
  waiting: number;
  link: string;
}): { subject: string; text: string; html: string } {
  const hi = input.name ? `Hi ${input.name.split(" ")[0]},` : "Hi,";
  const what =
    input.waiting === 1
      ? `A customer wrote to ${input.businessName} and it needs you.`
      : `${input.waiting} messages for ${input.businessName} need you.`;
  const how =
    "Tap the button to see it. That also confirms your email, so Waggle can keep telling you.";
  const fine = "Didn't sign up for Waggle? Ignore this email.";
  return {
    subject:
      input.waiting === 1
        ? `A message for ${input.businessName} needs you`
        : `${input.waiting} messages for ${input.businessName} need you`,
    text: [hi, "", what, how, "", `Open it: ${input.link}`, "", fine].join("\n"),
    html: brandedEmail({
      eyebrow: { text: "A customer wrote", tone: "honey" },
      title: input.waiting === 1 ? "A message needs you" : "Messages need you",
      bodyHtml:
        paragraph(`${hi} ${what}`) +
        paragraph(how) +
        `<div style="margin:0 0 16px">${honeyButton(input.link, "Open it")}</div>` +
        paragraph(fine, { muted: true }),
      because: "signed up for Waggle",
      preheader: what,
    }),
  };
}

/**
 * The first alert for someone who hasn't confirmed: claimed once per person
 * (email_confirmations.first_alert_sent_at), sent with a confirm-and-open link. It also counts as
 * the day's confirm email, so the daily reminder doesn't follow right behind it. Returns the
 * mailer's result when it went out, null when it was already used (or they confirmed meanwhile).
 */
export async function sendFirstAlertUnconfirmed(
  db: ServiceClient,
  mailer: Mailer,
  input: {
    userId: string;
    name: string | null;
    businessName: string;
    waiting: number;
    next: string;
    appUrl: string;
    idempotencyKey: string;
  },
  now: Date,
): Promise<{ mode: "sent" | "logged"; providerId: string | null } | null> {
  const { data: claimed, error } = await db
    .from("email_confirmations")
    .update({ first_alert_sent_at: now.toISOString(), sent_at: now.toISOString() })
    .eq("user_id", input.userId)
    .is("confirmed_at", null)
    .is("first_alert_sent_at", null)
    .select("email, sent_at");
  if (error) throw new Error(`first alert claim failed: ${error.message}`);
  const row = claimed?.[0];
  if (!row?.email) return null;
  try {
    const link = await createConfirmOpenLink(db, {
      userId: input.userId,
      email: row.email,
      next: input.next,
      appUrl: input.appUrl,
      now,
    });
    const result = await mailer.send({
      ...firstAlertEmail({
        name: input.name,
        businessName: input.businessName,
        waiting: input.waiting,
        link,
      }),
      to: [row.email],
      idempotencyKey: input.idempotencyKey,
    });
    return { mode: result.mode, providerId: result.providerId };
  } catch (e) {
    // Not sent: free the claim so a later run tries again.
    await db
      .from("email_confirmations")
      .update({ first_alert_sent_at: null })
      .eq("user_id", input.userId)
      .eq("first_alert_sent_at", now.toISOString());
    throw e;
  }
}
