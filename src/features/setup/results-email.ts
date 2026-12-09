// Quiet accounts, part 4 (board "Quiet accounts: the whole flow", column "7 · Results email",
// approved 4 Dec): one email right after the read, so the advice is there after the owner closes
// the tab. Its button opens step 2 (/setup/first-post) through sign-in. Decided 4 Dec: quiet
// owners first ("quiet" and "new" paths), busy owners later; a busy version plugs in as its own
// composer in RESULTS_EMAILS. Numbers only: never a customer's message text. Pure, tested.

import { brandedEmail, brandedText, escapeHtml, honeyButton, paragraph } from "@/lib/email/frame";
import { hoursRange, weekdayOf, WEEKDAY_SHORT, type PlanTime } from "./next-posts";
import { quietCopy, type ReadPath, type ReadTag } from "./quiet-path";

/** The paths that get the email today. Busy owners get none yet (decided 4 Dec). */
export type ResultsEmailPath = Exclude<ReadPath, "busy">;

/** "Right after the read": a path saved longer ago than this never gets the email. */
export const RESULTS_EMAIL_WINDOW_MS = 24 * 60 * 60_000;

/** Where the button lands, after sign-in (signInNext allows exactly this path). */
export const FIRST_POST_PATH = "/setup/first-post";

// --- Once only --------------------------------------------------------------------------------

export type ResultsEmailDecision = "send" | "not_now";

/**
 * Pure: whether the business's results email may go out now. Only with QUIET_PATH_ENABLED on,
 * for a quiet or new path saved within the window, never for an offboarded business, and never
 * when it was already handled (sent, skipped, or being sent: tenants.results_email_state).
 */
export function resultsEmailDecision(input: {
  enabled: boolean;
  path: string | null;
  pathAt: string | null;
  state: string | null;
  offboarded: boolean;
  now: Date;
}): ResultsEmailDecision {
  if (!input.enabled || input.offboarded || input.state !== null) return "not_now";
  if (input.path !== "quiet" && input.path !== "new") return "not_now";
  const at = input.pathAt ? Date.parse(input.pathAt) : Number.NaN;
  if (Number.isNaN(at) || input.now.getTime() - at > RESULTS_EMAIL_WINDOW_MS) return "not_now";
  return "send";
}

// --- Who gets it ------------------------------------------------------------------------------

export interface TeamMember {
  userId: string;
  role: string;
  email: string | null;
  fullName: string | null;
  allBrands: boolean;
  tenantIds: readonly string[];
}

export interface ResultsRecipient {
  userId: string;
  email: string;
  firstName: string | null;
  /** False: hasn't opened Waggle's confirm link yet; the button confirms and opens (fix 1). */
  confirmed: boolean;
}

/**
 * Pure: the organization's Owners who can see this business, with an address and not opted out
 * of check-in emails. Onboarding fix 1 (4 Dec, "the email confirms itself"): an Owner who hasn't
 * confirmed gets it too (flagged, so their button confirms the address); nobody waits anymore.
 */
export function resultsEmailRecipients(
  team: readonly TeamMember[],
  input: { tenantId: string; unconfirmed: ReadonlySet<string>; optedOut: ReadonlySet<string> },
): { to: ResultsRecipient[]; reason: "ok" | "no_owner" | "opted_out" } {
  const owners = team.filter(
    (m) =>
      m.role === "owner" &&
      !!m.email?.trim() &&
      (m.allBrands || m.tenantIds.includes(input.tenantId)),
  );
  const to = owners
    .filter((m) => !input.optedOut.has(m.userId))
    .map((m) => ({
      userId: m.userId,
      email: m.email!.trim(),
      firstName: m.fullName?.trim().split(/\s+/)[0] || null,
      confirmed: !input.unconfirmed.has(m.userId),
    }));
  if (to.length) return { to, reason: "ok" };
  return { to, reason: owners.length ? "opted_out" : "no_owner" };
}

// --- The email --------------------------------------------------------------------------------

export interface ResultsEmailInput {
  firstName: string | null;
  businessName: string | null;
  /** "@sunnysidebakery", or a Page's name; null when not known. */
  handle: string | null;
  /** "Facebook", "Instagram". */
  platform: string;
  /** The page's own posts in the 30 days; null when not known. */
  postsFound: number | null;
  /** Comments and DMs found in the 30 days (a count, never their text). */
  messages: number;
  /** Of those, still waiting for an answer. */
  waiting: number;
  /** The read worked (a failed read is the "new" path with no numbers). */
  readOk: boolean;
  tag: ReadTag;
  /** The next posts' days and times at the account's best hours; null: plain good hours. */
  bestTimes: readonly PlanTime[] | null;
  appUrl: string;
  /** The main button's link when it isn't plain sign-in: a confirm-and-open link (fix 1). */
  buttonHref?: string | null;
}

export interface ComposedEmail {
  subject: string;
  preheader: string;
  text: string;
  html: string;
}

/** The board's words table, "Results email, step 1". Replies: posts that ask bring messages. */
export const FIRST_STEP: Record<ReadTag, string> = {
  engagement: "Post a question this week.",
  brand: "Post this week so people see your name.",
  replies: "Post a question this week.",
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const andList = (names: readonly string[]) =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** "@name", or a Page's name as it is; null when blank. */
export function handleWords(handle: string | null): string | null {
  const n = (handle ?? "").trim().replace(/^@/, "");
  if (!n) return null;
  return /\s/.test(n) ? n : `@${n}`;
}

/** Step 2: the best hours when Waggle knows them, else plain good hours (never "your best"). */
export function hoursStep(times: readonly PlanTime[] | null): string {
  if (!times?.length) return "Post at good hours: weekday mornings, around 8 AM.";
  const days = [...new Set(times.map((t) => weekdayOf(t.day)))].sort((a, b) => a - b);
  const range = hoursRange(times.map((t) => t.time));
  return `Post at your best hours: ${andList(days.map((d) => WEEKDAY_SHORT[d]))}, ${range}.`;
}

/** "2 posts · 3 comments and messages · 1 still waiting" (the waiting part only when some). */
export function foundLine(input: {
  postsFound: number | null;
  messages: number;
  waiting: number;
}): string {
  return [
    input.postsFound === null ? null : plural(input.postsFound, "post", "posts"),
    input.messages === 1 ? "1 comment or message" : `${input.messages} comments and messages`,
    input.waiting > 0 ? `${input.waiting} still waiting` : null,
  ]
    .filter((p): p is string => p !== null)
    .join(" · ");
}

interface Body {
  subject: string;
  preheader: string;
  /** Greeting, what was found, why: plain text paragraphs. */
  lead: string[];
  why: string;
  tagLine: string;
  /** Step 3: the words and, when there are messages waiting, the Answer link. */
  third: { text: string; answer: boolean };
}

function render(input: ResultsEmailInput, body: Body): ComposedEmail {
  const base = input.appUrl.replace(/\/$/, "");
  const button = {
    href: input.buttonHref || `${base}/login?next=${encodeURIComponent(FIRST_POST_PATH)}`,
    label: "Write my first post",
  };
  const answerUrl = `${base}/inbox`;
  const settingsUrl = `${base}/settings/notifications`;
  const business = input.businessName?.trim() || "your business";
  const because = `an Owner of ${business}`;
  const first = FIRST_STEP[input.tag];
  const second = hoursStep(input.bestTimes);
  const footer = "Sent once, right after Waggle read your page.";

  const step = (n: number, inner: string) =>
    `<tr><td style="padding:0 10px 12px 0;vertical-align:top;width:26px"><span style="display:inline-block;width:22px;height:22px;line-height:22px;text-align:center;border-radius:11px;background:#FFF4D9;color:#7A4F00;font-size:12px;font-weight:700">${n}</span></td>` +
    `<td style="padding:0 0 12px;font-size:15px;line-height:1.5;color:#4F4A40;vertical-align:top">${inner}</td></tr>`;
  const answerLink = body.third.answer
    ? ` <a href="${escapeHtml(answerUrl)}" style="color:#7A4F00;font-weight:600;text-decoration:underline">Answer</a>`
    : "";
  const html = brandedEmail({
    title: body.subject,
    preheader: body.preheader,
    businessName: input.businessName?.trim() || null,
    bodyHtml:
      body.lead.map((l) => paragraph(l)).join("") +
      paragraph(body.why, { muted: true }) +
      paragraph(body.tagLine) +
      `<p style="margin:0 0 10px;font-size:15px;font-weight:600;color:#17140F">Do this:</p>` +
      `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:0 0 8px">` +
      step(
        1,
        `${escapeHtml(first)}<div style="margin:10px 0 0">${honeyButton(button.href, button.label)}</div>`,
      ) +
      step(2, escapeHtml(second)) +
      step(3, escapeHtml(body.third.text) + answerLink) +
      `</table>` +
      paragraph(footer, { muted: true }),
    button: null,
    because,
    settingsUrl,
  });
  const text = brandedText({
    title: body.subject,
    lines: [
      ...body.lead.flatMap((l) => [l, ""]),
      body.why,
      "",
      body.tagLine,
      "",
      "Do this:",
      `1. ${first}`,
      `   ${button.label}: ${button.href}`,
      `2. ${second}`,
      `3. ${body.third.text}${body.third.answer ? ` Answer: ${answerUrl}` : ""}`,
      "",
      footer,
    ],
    because,
    settingsUrl,
  });
  return { subject: body.subject, preheader: body.preheader, text, html };
}

const hello = (firstName: string | null) => (firstName ? `Hi ${firstName}, ` : "Hi, ");

const pageOf = (input: ResultsEmailInput) => {
  const name = input.businessName?.trim();
  const handle = handleWords(input.handle);
  if (name && handle && handle !== name) return `${name} (${handle})`;
  return name || handle || "your page";
};

const waitingStep = (waiting: number) =>
  waiting > 0
    ? {
        text: `Answer the ${waiting === 1 ? "1 waiting message" : `${waiting} waiting messages`}.`,
        answer: true,
      }
    : { text: "When people comment or message, Waggle drafts the answers for you.", answer: false };

/** The quiet path: fewer than 5 comments and messages in 30 days. */
export function quietResultsEmail(input: ResultsEmailInput): ComposedEmail {
  const found = foundLine(input);
  const posts =
    input.postsFound === null
      ? null
      : input.postsFound === 0
        ? "No posts in 30 days means your followers' feeds don't show you."
        : `${plural(input.postsFound, "post", "posts")} in 30 days isn't enough to stay in your followers' feeds.`;
  return render(input, {
    subject: `Your last 30 days on ${input.platform}, and 3 things to do`,
    preheader: `What we found: ${found}.`,
    lead: [
      `${hello(input.firstName)}Waggle read the last 30 days of ${pageOf(input)} on ${input.platform}.`,
      `What we found: ${found}.`,
    ],
    why: `Why it's quiet: ${input.platform} shows pages that post often to more people.${posts ? ` ${posts}` : ""}`,
    tagLine: quietCopy({ path: "quiet", tag: input.tag, brandName: input.businessName }).line,
    third: waitingStep(input.waiting),
  });
}

/** The "new" path: nothing in 30 days (a new page), or the read didn't work. */
export function newResultsEmail(input: ResultsEmailInput): ComposedEmail {
  const lead = input.readOk
    ? [
        `${hello(input.firstName)}Waggle read the last 30 days of ${pageOf(input)} on ${input.platform}.`,
        "What we found: no posts, comments or messages yet. A good place to start.",
      ]
    : [
        `${hello(input.firstName)}Waggle connected to ${pageOf(input)} on ${input.platform}.`,
        "Your page is ready for its first post.",
      ];
  return render(input, {
    subject: `Let's start your ${input.platform} page: 3 things to do`,
    preheader: "Your first post, the hours to post at, and what Waggle does next.",
    lead,
    why: `Why start now: ${input.platform} shows pages that post often to more people, so a first post and one each week get you seen.`,
    tagLine: quietCopy({ path: "new", tag: input.tag, brandName: input.businessName }).line,
    third: waitingStep(input.waiting),
  });
}

/**
 * One composer per path. Busy owners get none yet (decided 4 Dec: quiet owners first); their
 * version goes here as `busy` when it's designed.
 */
export const RESULTS_EMAILS: Record<ResultsEmailPath, (input: ResultsEmailInput) => ComposedEmail> =
  {
    quiet: quietResultsEmail,
    new: newResultsEmail,
  };

/** Pure: the email for this path, or null when the path gets none (busy, for now). */
export function resultsEmailFor(path: ReadPath, input: ResultsEmailInput): ComposedEmail | null {
  return path === "busy" ? null : RESULTS_EMAILS[path](input);
}
