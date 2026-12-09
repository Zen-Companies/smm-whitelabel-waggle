import type { ProviderLog } from "@/lib/social";
import { platformName } from "./derive";

// Staff → Customers, connect tries (board "Connect tries: what happened, step by step", approved
// 26 Nov): one timeline per try joining Waggle's connect_attempts row with Zernio's activity log,
// read live when staff open the page. Pure, tested. Codes, ids and Zernio's or the platform's
// own error text only: never anything the customer typed (CLAUDE.md rule 10).

/**
 * Staff wording only (hotfix 6 Dec): a try with nothing back reads "Didn't finish" after this long.
 * The stored outcome still turns "abandoned" at the accounts' 2-hour sweep (unchanged).
 */
export const DIDNT_FINISH_AFTER_MS = 15 * 60 * 1000;
/** Zernio's log is read from a minute before the tap... */
export const LOG_LEAD_MS = 60 * 1000;
/** ...to at most 3 hours after it. */
export const LOG_SPAN_MS = 3 * 60 * 60 * 1000;
/** The sign-in link is made right after the tap; a request further out isn't this try's. */
const LINK_SPAN_MS = 2 * 60 * 1000;

export interface TraceAttempt {
  platform: string;
  startedAt: string;
  returnedAt: string | null;
  outcome: string | null;
  outcomeAt: string | null;
  userAgentClass: string | null;
  userAgent: string | null;
  zernioRequestId: string | null;
  /** 8 Dec: the owner came back to Waggle without finishing, and after how long. */
  cameBackAt?: string | null;
  awayMs?: number | null;
}

/** The window of Zernio's log one try is read over. */
export function logWindow(startedAt: string, now: Date): { from: string; to: string } {
  const start = Date.parse(startedAt);
  return {
    from: new Date(start - LOG_LEAD_MS).toISOString(),
    to: new Date(Math.min(start + LOG_SPAN_MS, now.getTime())).toISOString(),
  };
}

export type StepState = "done" | "failed" | "waiting" | "todo" | "unknown";

export interface TraceStep {
  key: "tapped" | "link" | "signin" | "came_back" | "back" | "connected";
  at: string | null;
  title: string;
  by: "Waggle" | "Zernio";
  state: StepState;
  /** Plain words after the title (status, handle). */
  detail: string | null;
  /** Zernio's or the platform's own message, shown word for word. */
  quote: string | null;
  /** Zernio's request id, to copy. */
  requestId: string | null;
  /** What staff can tell the customer, when known. */
  hint: string | null;
}

export interface Deduction {
  headline: string;
  reason: string | null;
  basis: string;
}

export interface ConnectStory {
  steps: TraceStep[];
  /** Only when Zernio has no sign-in answer and the try didn't connect. */
  likely: Deduction | null;
}

const minutesBetween = (a: number, b: number) => Math.max(0, Math.floor((b - a) / 60000));

const STATUS_TEXT: Record<number, string> = {
  200: "OK",
  201: "Created",
  400: "Bad request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not found",
  409: "Conflict",
  422: "Unprocessable",
  429: "Too many requests",
  500: "Server error",
  502: "Bad gateway",
  503: "Unavailable",
};

const pathOnly = (p: string) => p.split("?")[0]!.replace(/\/+$/, "");

/** Zernio's `GET /v1/connect/<platform>` for this try: its request id, else the nearest one. */
export function findLinkRequest(a: TraceAttempt, logs: readonly ProviderLog[]): ProviderLog | null {
  const start = Date.parse(a.startedAt);
  const candidates = logs.filter((l) => {
    if (l.type !== "api_request") return false;
    const path = l.path ? pathOnly(l.path) : "";
    const isConnect =
      path.endsWith(`/connect/${a.platform}`) ||
      (l.operationId === "getConnectUrl" && (!path || path.endsWith(`/${a.platform}`)));
    if (!isConnect) return false;
    const t = Date.parse(l.createdAt);
    return t >= start - LOG_LEAD_MS && t <= start + LINK_SPAN_MS;
  });
  if (a.zernioRequestId) {
    const same = candidates.find((l) => l.requestId === a.zernioRequestId);
    if (same) return same;
  }
  return (
    candidates.sort(
      (x, y) =>
        Math.abs(Date.parse(x.createdAt) - start) - Math.abs(Date.parse(y.createdAt) - start),
    )[0] ?? null
  );
}

const isConnectEntry = (l: ProviderLog) =>
  l.type === "connections" &&
  (l.status === "success" ||
    l.status === "failed" ||
    l.action === "account.connected" ||
    l.eventType === "connect_success" ||
    l.eventType === "connect_failed");

const isSuccess = (l: ProviderLog) =>
  l.action === "account.connected" ||
  l.eventType === "connect_success" ||
  (l.status === "success" && l.action !== "account.disconnected");

/**
 * Zernio's sign-in answer for this try: the first connections entry for the platform after the
 * tap and before `until` (the next try on the same platform, so a later try's answer isn't
 * borrowed).
 */
export function findSignIn(
  a: TraceAttempt,
  logs: readonly ProviderLog[],
  until: string | null,
): ProviderLog | null {
  const start = Date.parse(a.startedAt) - LOG_LEAD_MS;
  const end = until ? Date.parse(until) : start + LOG_LEAD_MS + LOG_SPAN_MS;
  return (
    logs
      .filter((l) => {
        if (!isConnectEntry(l)) return false;
        if (l.platform && l.platform !== a.platform) return false;
        const t = Date.parse(l.createdAt);
        return t >= start && t < end;
      })
      .sort((x, y) => Date.parse(x.createdAt) - Date.parse(y.createdAt))[0] ?? null
  );
}

/** Zernio's message (or its error code) when it names a fix the customer can make. */
export function fixHint(
  message: string | null,
  platform: string,
  code: string | null = null,
): string | null {
  // Real log (23 Nov): code no_facebook_pages, message "Meta returned zero managed Pages".
  if (code === "no_facebook_pages" || code === "no_pages_granted")
    return "Can they fix it? Yes: they need a Facebook Page, ticked on Facebook's access step.";
  if (!message) return null;
  if (/no (facebook )?pages?|zero managed pages/i.test(message))
    return "Can they fix it? Yes: they need a Facebook Page.";
  if (/not (a )?(business|professional|creator)/i.test(message))
    return `Can they fix it? Yes: switch ${platformName(platform)} to a professional account.`;
  if (/(denied|cancel+ed|declined)/i.test(message))
    return "Can they fix it? Yes: try again and allow every step.";
  return null;
}

const isIphone = (ua: string | null) => !!ua && /iPhone|iPad|iPod/i.test(ua);
const META = new Set(["facebook", "instagram"]);
const IN_APP: Record<string, string> = {
  in_app_instagram: "Instagram",
  in_app_facebook: "Facebook",
  in_app_tiktok: "TikTok",
};

/** Platform facts staff can pass on (hotfix 6 Dec). */
const PLATFORM_HINT: Record<string, string> = {
  threads:
    "Threads needs a business or creator Instagram with Threads turned on, and signs in through Instagram (docs.zernio.com/platforms/threads).",
  linkedin:
    "LinkedIn: a personal profile or a company Page? They need to be an admin of the Page to connect it.",
};

export const platformHint = (platform: string): string | null => PLATFORM_HINT[platform] ?? null;

/** A try that's still open: no outcome, nothing back, and under 15 minutes old. */
const isOpen = (a: { outcome: string | null; startedAt: string }, now: Date) => {
  const age = now.getTime() - Date.parse(a.startedAt);
  return a.outcome === null && age >= 0 && age < DIDNT_FINISH_AFTER_MS;
};

/** Whose side a try with nothing back is on, in plain words (staff only). */
export function nothingBackLine(platform: string, open: boolean): string {
  const name = platformName(platform);
  return open
    ? `Nothing back from ${name} yet: they're probably still on its sign-in. Not an error on our side.`
    : `Nothing came back from ${name}: they didn't finish its sign-in. Not an error on our side.`;
}

/** "Most likely", deduced by Waggle from time since the link, the browser and the platform. */
export function deduce(a: TraceAttempt, linkAt: string | null, now: Date): Deduction {
  const name = platformName(a.platform);
  const since = Date.parse(linkAt ?? a.startedAt);
  const mins = minutesBetween(since, now.getTime());
  const cameBack = !!a.cameBackAt && a.returnedAt === null;
  const open = a.returnedAt === null && isOpen(a, now) && !cameBack;
  const after = cameBackDetail(a.awayMs ?? null);
  const headline = cameBack
    ? `Came back to Waggle${after ? ` ${after}` : ""} without finishing ${name}'s sign-in.`
    : open
      ? `In progress · ${mins} min, probably still on ${name}'s screens. Nothing back yet, not an error on our side.`
      : a.outcome === "returned_without_account"
        ? `Came back from ${name}'s sign-in without an account.`
        : a.returnedAt === null
          ? nothingBackLine(a.platform, false)
          : `Didn't finish ${name}'s sign-in.`;

  const inApp = a.userAgentClass ? IN_APP[a.userAgentClass] : undefined;
  let reason: string | null = null;
  if (inApp) {
    reason = `Opened inside ${inApp}'s browser, which often breaks sign-in. Ask them to open Waggle in Safari or Chrome.`;
  } else if (isIphone(a.userAgent) && META.has(a.platform)) {
    reason = `On iPhone, ${name} may open its own app and not return to the browser.`;
  } else if (a.userAgentClass === "desktop_browser" && META.has(a.platform)) {
    reason =
      "On a computer the usual reasons: no Facebook Page (a personal profile can't finish), the Page wasn't ticked on Facebook's \"what Waggle can access\" step, or the window was closed.";
  }
  const hint = platformHint(a.platform);
  if (hint) reason = reason ? `${reason} ${hint}` : hint;
  return {
    headline,
    reason,
    basis: `Deduced by Waggle: no answer from ${name} after the link.${
      open ? ' Shown as "Didn\'t finish" after 15 minutes if nothing comes back.' : ""
    }`,
  };
}

/**
 * The "What happened" steps for one try. `logs` is null when Zernio's log couldn't be read:
 * then only Waggle's own steps show.
 */
export function buildStory(input: {
  attempt: TraceAttempt;
  logs: readonly ProviderLog[] | null;
  /** The next try on the same platform, if any. */
  nextStartedAt: string | null;
  now: Date;
}): ConnectStory {
  const { attempt: a, logs, now } = input;
  const name = platformName(a.platform);
  const blank = { quote: null, requestId: null, hint: null, detail: null };
  const steps: TraceStep[] = [
    {
      ...blank,
      key: "tapped",
      at: a.startedAt,
      title: `Tapped ${name}`,
      by: "Waggle",
      state: "done",
    },
  ];

  let signIn: ProviderLog | null = null;
  let link: ProviderLog | null = null;
  if (logs) {
    link = findLinkRequest(a, logs);
    if (!link) {
      steps.push({
        ...blank,
        key: "link",
        at: null,
        title: "Sign-in link made",
        by: "Zernio",
        state: "unknown",
        detail: "not in Zernio's log",
        requestId: a.zernioRequestId,
      });
    } else {
      const code = link.statusCode;
      const ok = code !== null ? code < 400 : link.status !== "failed";
      steps.push({
        ...blank,
        key: "link",
        at: link.createdAt,
        title: ok ? "Sign-in link made" : "Sign-in link",
        by: "Zernio",
        state: ok ? "done" : "failed",
        detail: ok
          ? code !== null
            ? `${code} ${STATUS_TEXT[code] ?? ""}`.trim()
            : null
          : `failed · Zernio ${code ?? ""}`.trim(),
        quote: ok ? null : link.errorMessage,
        requestId: link.requestId,
        hint: ok ? null : "Waggle's side: send this request id to Zernio.",
      });
    }

    signIn = findSignIn(a, logs, input.nextStartedAt);
    if (!signIn) {
      steps.push({
        ...blank,
        key: "signin",
        at: null,
        title: `${name} sign-in`,
        by: "Zernio",
        state: "waiting",
        detail: `no answer from ${name} yet (Zernio has no callback)`,
      });
    } else if (isSuccess(signIn)) {
      steps.push({
        ...blank,
        key: "signin",
        at: signIn.createdAt,
        title: `${name} sign-in`,
        by: "Zernio",
        state: "done",
        detail: [
          "connected",
          signIn.successUsername ? `@${signIn.successUsername.replace(/^@/, "")}` : null,
          signIn.successAccountType ? `${signIn.successAccountType} account` : null,
        ]
          .filter(Boolean)
          .join(" · "),
      });
    } else {
      steps.push({
        ...blank,
        key: "signin",
        at: signIn.createdAt,
        title: `${name} sign-in`,
        by: "Zernio",
        state: "failed",
        detail: signIn.errorCode ? `failed · ${signIn.errorCode}` : "failed",
        quote: signIn.errorMessage,
        hint: fixHint(signIn.errorMessage, a.platform, signIn.errorCode ?? null),
      });
    }
  }

  // 8 Dec: back in Waggle by themselves, not through the sign-in's return.
  if (a.cameBackAt && !a.returnedAt) {
    steps.push({
      ...blank,
      key: "came_back",
      at: a.cameBackAt,
      title: "Came back to Waggle without finishing",
      by: "Waggle",
      state: "failed",
      detail: cameBackDetail(a.awayMs ?? null),
    });
  }
  steps.push({
    ...blank,
    key: "back",
    at: a.returnedAt,
    title: "Back in Waggle",
    by: "Waggle",
    state: a.returnedAt ? "done" : "todo",
  });
  const connected = a.outcome === "connected";
  steps.push({
    ...blank,
    key: "connected",
    at: connected ? (a.outcomeAt ?? a.returnedAt) : null,
    title: "Account connected",
    by: "Waggle",
    state: connected ? "done" : a.outcome && a.outcome !== "abandoned" ? "failed" : "todo",
  });

  const likely = logs && !signIn && !connected ? deduce(a, link?.createdAt ?? null, now) : null;
  return { steps, likely };
}

export interface TryWording {
  label: string;
  tone: "green" | "honey" | "grey" | "red";
  inProgress: boolean;
  /** Whose side it was, when nothing came back. */
  note: string | null;
}

/**
 * One try's staff label (hotfix 6 Dec): an error that came back keeps its outcome; nothing back
 * reads "In progress · N min" for 15 minutes, then "Didn't finish" (not "Abandoned" at 2 hours).
 */
export function tryWording(
  a: { platform: string; outcome: string | null; startedAt: string; returnedAt: string | null },
  now: Date,
): TryWording {
  if (a.outcome === "connected")
    return { label: "Connected", tone: "green", inProgress: false, note: null };
  if (a.outcome === "failed")
    return { label: "Failed", tone: "red", inProgress: false, note: null };
  if (a.outcome === "returned_without_account")
    return { label: "Came back, no account", tone: "red", inProgress: false, note: null };
  if (a.returnedAt === null) {
    if (isOpen(a, now)) {
      const mins = Math.floor((now.getTime() - Date.parse(a.startedAt)) / 60000);
      return {
        label: `In progress · ${mins} min`,
        tone: "honey",
        inProgress: true,
        note: nothingBackLine(a.platform, true),
      };
    }
    return {
      label: "Didn't finish",
      tone: "grey",
      inProgress: false,
      note: nothingBackLine(a.platform, false),
    };
  }
  return { label: "Open", tone: "grey", inProgress: false, note: null };
}

/** "In progress · N min" for a try with no outcome under 15 minutes old, else null. */
export function tryInProgress(
  a: { outcome: string | null; startedAt: string },
  now: Date,
): string | null {
  if (!isOpen(a, now)) return null;
  return `In progress · ${Math.floor((now.getTime() - Date.parse(a.startedAt)) / 60000)} min`;
}

/**
 * The list's and the page's status. Stuck at Connect with a try still open under 15 minutes reads
 * "In progress · N min" instead (board, 26 Nov; 15 minutes since the hotfix of 6 Dec).
 */
export function connectStatusLabel(input: {
  stage: string;
  stageLabel: string;
  /** The newest try's outcome and start, when there is one. */
  lastTry: { outcome: string | null; startedAt: string } | null;
  now: Date;
}): { label: string; inProgress: boolean } {
  if (input.stage === "active") return { label: "Active", inProgress: false };
  if (input.stage === "no_business") {
    return { label: "Signed up · never tapped Connect", inProgress: false };
  }
  const open =
    input.stage === "connect" && input.lastTry ? tryInProgress(input.lastTry, input.now) : null;
  return open
    ? { label: open, inProgress: true }
    : { label: `Stuck at ${input.stageLabel}`, inProgress: false };
}

// ── Retries close together (hotfix 6 Dec) ──────────────────────────────────────────────────────

/** Tries on the same platform this close to the one before read as one entry. */
export const GROUP_GAP_MS = 10 * 60 * 1000;

/** "11 s", "4 min", "2 h". */
export function gapText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${Math.round(s / 3600)} h`;
}

/**
 * Tries grouped newest first: back-to-back tries on the same platform, each within GROUP_GAP_MS
 * of the one before, become one group (newest try first inside it).
 */
export function groupTries<T extends { platform: string; startedAt: string }>(
  attempts: readonly T[],
  gapMs: number = GROUP_GAP_MS,
): T[][] {
  const sorted = [...attempts].sort((x, y) => Date.parse(y.startedAt) - Date.parse(x.startedAt));
  const groups: T[][] = [];
  for (const a of sorted) {
    const g = groups[groups.length - 1];
    const prev = g?.[g.length - 1];
    if (
      g &&
      prev &&
      prev.platform === a.platform &&
      Date.parse(prev.startedAt) - Date.parse(a.startedAt) <= gapMs
    ) {
      g.push(a);
    } else {
      groups.push([a]);
    }
  }
  return groups;
}

/** "Threads", or "Threads ×2 (11 s apart)", or "Threads ×3 (within 4 min)". */
export function groupLabel(group: readonly { platform: string; startedAt: string }[]): string {
  const first = group[0];
  if (!first) return "";
  const name = platformName(first.platform);
  if (group.length === 1) return name;
  const times = group.map((a) => Date.parse(a.startedAt));
  const spread = gapText(Math.max(...times) - Math.min(...times));
  return `${name} ×${group.length} (${group.length === 2 ? `${spread} apart` : `within ${spread}`})`;
}

// ── What happened after the tap (8 Dec) ─────────────────────────────────────────────────────────

/** "after 8 s", or null when the time isn't known. */
export function cameBackDetail(awayMs: number | null): string | null {
  return awayMs === null || awayMs < 0 ? null : `after ${gapText(awayMs)}`;
}

/** "Came back after 8 s without finishing", for a try that came back with nothing finished. */
export function cameBackLine(a: {
  cameBackAt: string | null;
  awayMs: number | null;
  returnedAt: string | null;
}): string | null {
  if (!a.cameBackAt || a.returnedAt) return null;
  const after = cameBackDetail(a.awayMs);
  return after ? `Came back ${after} without finishing` : "Came back without finishing";
}

/** The owner's answer to "What happened?", in the chip's own words. */
const REASON_WORDS: Record<string, string> = {
  closed: "I closed it",
  error: "It showed an error",
  no_business_account: "I don't have a business account or Page",
  couldnt_log_in: "I couldn't log in",
  other: "Something else",
};

export const reasonWords = (reason: string | null): string | null =>
  reason ? (REASON_WORDS[reason] ?? reason) : null;

/** 'They said: "I closed it"', with their note when given. */
export function ownerSaidLine(reason: string | null, note: string | null): string | null {
  const words = reasonWords(reason);
  if (!words) return null;
  return note ? `They said: "${words}" · "${note}"` : `They said: "${words}"`;
}

const SCREENS: Record<string, string> = {
  setup_connect: "Setup › Connect",
  setup_step2: "Setup › step 2",
  next_account: "Setup › next account",
  settings_accounts: "Settings › Connected accounts",
  settings: "Settings",
  today: "Today",
  catch_up: "What you missed",
};

/** Where the tap was, in plain words ("Setup › Connect"). */
export function screenName(origin: string | null): string | null {
  if (!origin) return null;
  return (
    SCREENS[origin] ??
    origin
      .split("_")
      .filter(Boolean)
      .map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
      .join(" ")
  );
}

/** "From Setup › Connect · 3rd try · first account · 12 s on the screen before tapping". */
export function contextLine(a: {
  originScreen: string | null;
  tryNumber: number | null;
  firstAccount: boolean | null;
  msOnScreenBeforeTap: number | null;
}): string | null {
  const parts: string[] = [];
  const screen = screenName(a.originScreen);
  if (screen) parts.push(`From ${screen}`);
  if (a.tryNumber !== null && a.tryNumber >= 0) parts.push(`${ordinal(a.tryNumber + 1)} try`);
  if (a.firstAccount) parts.push("first account");
  if (a.msOnScreenBeforeTap !== null) {
    parts.push(`${gapText(a.msOnScreenBeforeTap)} on the screen before tapping`);
  }
  return parts.length ? parts.join(" · ") : null;
}

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th"}`;
}
