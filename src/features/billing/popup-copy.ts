import { platformLabel } from "@/lib/social/platforms";
import {
  startTrialLabel,
  TRIAL,
  trialStartedLine,
  yourTrial,
  type PaidPlanId,
  type Plan,
  type PlanId,
} from "./plans";
import { firstChargeAt } from "./first-charge";
import { chargeDay } from "./trial-reminder";
import { countdownOf, popupCountdown, type OpenDm } from "./dm-countdown";
import type { ReplyPain } from "./reply-pain";
import type { OfferReason } from "./upgrade";

// The upgrade pop-up (Walter's pop-ups plan, board "Replica update … upgrade pop-ups", approved 23
// Nov): one layout, six versions. A accounts, B Worker Bee, C replies, D reconnect, E Team, F try
// Solo / welcome. Every version has the same parts: a strip of three boxes, a headline naming the
// tap, one comparison line, a honey box with the brand's own numbers (dropped when there are
// none, never invented), three ticks, the pay buttons, the "$0 today" note and the quiet way out.
// Every plan number comes from the plans as staff set them (Staff → Plans). Pure.

export type PopupVersion =
  /** A: an account, named when the tap knows which. */
  | { v: "accounts"; platform: string | null }
  /** A, setup step 1: picking a second platform on Free. */
  | { v: "accounts_pick"; picked: string[] }
  /** B: Worker Bee, for every message or one kind of message. */
  | { v: "worker_bee"; topic: WorkerBeeTopic | null }
  /** C: out of replies, or running low. */
  | { v: "replies"; level: "out" | "low" }
  /** D: reconnect after 30 days away. */
  | { v: "idle"; platform: string | null }
  /** E: a Team feature. */
  | { v: "team"; sub: "invite" | "brands" | "follow_ups" | "leads" }
  /** F: the Try Solo banner, or the welcome after setup. */
  | { v: "try"; sub: "banner" | "welcome" };

/** The kinds of message Reply rules sets one by one (approvals' configurable categories). */
export const WORKER_BEE_TOPICS = ["faq", "lead"] as const;
export type WorkerBeeTopic = (typeof WORKER_BEE_TOPICS)[number];
const TOPIC_WORDS: Record<WorkerBeeTopic, { label: string; phrase: string }> = {
  faq: { label: "Questions", phrase: "questions" },
  lead: { label: "Leads", phrase: "people who want to buy" },
};

/** What the page's address adds to `?upgrade=`: the platform tapped, those picked, a topic. */
export interface PopupParams {
  platform?: string | null;
  /** Setup step 1: "instagram,tiktok". */
  platforms?: string | null;
  topic?: string | null;
}

const PLATFORM_ID = /^[a-z]{2,20}$/;
const cleanPlatform = (p: string | null | undefined) => (p && PLATFORM_ID.test(p) ? p : null);

/** Pure: which version a reason opens on Free, with what the address says. */
export function popupVersion(
  reason: OfferReason | "welcome",
  params: PopupParams = {},
  replies: "out" | "low" = "out",
): PopupVersion {
  switch (reason) {
    case "accounts":
    case "extra_account": {
      const picked = (params.platforms ?? "")
        .split(",")
        .map((p) => cleanPlatform(p.trim()))
        .filter((p): p is string => !!p)
        .slice(0, 3);
      if (picked.length >= 2) return { v: "accounts_pick", picked };
      return { v: "accounts", platform: cleanPlatform(params.platform) };
    }
    case "auto_reply": {
      const topic = (WORKER_BEE_TOPICS as readonly string[]).includes(params.topic ?? "")
        ? (params.topic as WorkerBeeTopic)
        : null;
      return { v: "worker_bee", topic };
    }
    case "out":
      return { v: "replies", level: "out" };
    case "replies":
    case "top_up":
      return { v: "replies", level: replies };
    case "idle":
      return { v: "idle", platform: cleanPlatform(params.platform) };
    case "team":
      return { v: "team", sub: "invite" };
    case "brands":
      return { v: "team", sub: "brands" };
    case "follow_ups":
      return { v: "team", sub: "follow_ups" };
    case "leads":
      return { v: "team", sub: "leads" };
    case "nudge":
      return { v: "try", sub: "banner" };
    case "welcome":
      return { v: "try", sub: "welcome" };
  }
}

/** The brand's own numbers, loaded when the pop-up opens (popup-facts.ts). Any may be missing. */
export interface PopupFacts {
  /** Connected platforms' ids, oldest first. */
  connected: string[];
  brandName: string | null;
  /** From the brand's latest catch-up (the 30-day read). */
  scan: {
    platform: string;
    /** "Wanted to buy": Jev leads plus price or order questions, nobody answered. */
    buyers: number;
    /** DMs past Meta's 24-hour window (one per conversation, spam left out). */
    lockedDms: number;
    /** Catch-up messages answered (sent), by kind. */
    answeredDms: number;
    answeredComments: number;
  } | null;
  pain: ReplyPain | null;
  /** This month's AI replies. */
  usage: { used: number; allowance: number; resetsOn: string } | null;
  /** Open DMs (waiting for the owner) still inside their reply window, nearest first. */
  openDms: OpenDm[];
}

export const NO_FACTS: PopupFacts = {
  connected: [],
  brandName: null,
  scan: null,
  pain: null,
  usage: null,
  openDms: [],
};

/** A run of text, bold or not: the honey box's "**13 people** wanted to buy…". */
export interface Seg {
  text: string;
  bold?: boolean;
}

export interface StripBox {
  title: string;
  text: string;
  /** done: green (connected); now: honey (what the tap adds); open: dashed (room left). */
  tone: "done" | "now" | "open";
  /**
   * The picture on top of the box (Walter's spec, 24 Nov): a platform's real logo, the bee for
   * Worker Bee, else a plain ✓ (done) or + (now, open).
   */
  platform?: string | null;
  bee?: boolean;
}

export interface Tick {
  bee: boolean;
  bold: string;
  rest: string | null;
}

export interface PopupContent {
  plan: PaidPlanId;
  strip: StripBox[];
  headline: string;
  sub: string;
  honey: Seg[] | null;
  /**
   * The DM countdown (Playbook round 2, 26 Nov) under the headline in B, C and F: "4 DMs close in
   * 3 h. …". Red under 1 hour. Null when no open DM closes within 24 hours.
   */
  countdown: { segs: Seg[]; urgent: boolean } | null;
  ticks: Tick[];
  /** "Add a card, pay $0 today. Then $49 a month after your free month. …" (never a date, Jason). */
  note: string;
  /** Under the note with a trial (Pricing Bible): "We email you 3 days before the first charge." */
  reminder: string | null;
  /** The card button: "Start my free month", or without a trial "Pay with a card". */
  cardLabel: string;
  keep: { label: string; kind: "close" | "inbox" };
  /** × in the corner, Esc and the backdrop close it (not when out of replies). */
  closable: boolean;
  /** After Stripe's return: "Your free month has started.", without a trial "You're on Solo." */
  success: string;
  /** The success moment (24 Nov): "Solo" and "$49 a month". */
  planName: string;
  price: string;
}

export interface PopupInput {
  version: PopupVersion;
  plans: Record<PlanId, Plan>;
  /** The organization's first paid plan starts with the trial. */
  trial: boolean;
  /** How long: the first month (30 days), more with banked referral months. */
  trialDays?: number;
  facts: PopupFacts;
  now: Date;
  /**
   * The business's time zone (first-charge.ts): with it, a free month's note says the real day of
   * the first charge (Jason, 30 Nov: "$0 today, then $49 on <date>").
   */
  timeZone?: string | null;
}

const n = (v: number) => v.toLocaleString("en-US");
const plural = (k: number, one: string, many: string) => `${n(k)} ${k === 1 ? one : many}`;
const label = (id: string) => platformLabel(id);

/**
 * The Try Solo headline (Walter's playbook, 25 Nov): "Try Solo. Your first month is free." A
 * promotion or a friend's link with more days: "Try Solo. 60 days free."
 */
export function tryHeadline(solo: Plan, trialDays: number = TRIAL.days): string {
  return trialDays === TRIAL.days
    ? `Try ${solo.name}. Your first month is free.`
    : `Try ${solo.name}. ${n(trialDays)} days free.`;
}

/** Pure: the plan a version offers (Team features go straight to Team). */
export const offeredBy = (v: PopupVersion): PaidPlanId => (v.v === "team" ? "business" : "solo");

/** The reminder email before the first charge (Pricing Bible: Stripe's trial_will_end, 3 days). */
export const TRIAL_REMINDER = "We email you 3 days before the first charge.";

/** "About 300 replies a month": the plan's own number (Staff → Plans), never hard-coded. */
export const aboutReplies = (plan: Plan) => `About ${n(plan.replies)} replies a month`;

/** Worker Bee in the Solo offer (Walter's playbook, 25 Nov; Bible: "regular questions"). */
export const WORKER_BEE_LINE = "answers regular questions for you, day or night, once you trust it";

/** Pure: the "$0 today" note and the success line. */
export function payWords(
  plan: Plan,
  free: Plan,
  trial: boolean,
  trialDays: number = TRIAL.days,
  /** The real day of the first charge, when known (Jason, 30 Nov). */
  chargeOn: string | null = null,
): { note: string; reminder: string | null; cardLabel: string; success: string; price: string } {
  const price = `$${n(plan.monthlyUsd)} a month`;
  const perMonth = price;
  return trial
    ? {
        price: perMonth,
        // The real first-charge day when known (Jason, 30 Nov, replacing "never a date" of 26 Nov).
        note: chargeOn
          ? `Add a card, pay $0 today. Then $${n(plan.monthlyUsd)} on ${chargeOn}, then monthly. Cancel before then and you pay nothing.`
          : `Add a card, pay $0 today. Then ${price} after ${yourTrial(trialDays)}. Cancel before it ends and you pay nothing.`,
        reminder: TRIAL_REMINDER,
        cardLabel: startTrialLabel(trialDays),
        success: trialStartedLine(trialDays),
      }
    : {
        price: perMonth,
        note: `Pay $${n(plan.monthlyUsd)} today, then every month. Cancel any time and you go back to ${free.name}.`,
        reminder: null,
        cardLabel: "Pay with a card",
        success: `You’re on ${plan.name}.`,
      };
}

function soloTicks(solo: Plan, free: Plan, used: number | null): Tick[] {
  return [
    {
      bee: false,
      bold: plural(solo.accounts, "account", "accounts"),
      rest:
        used !== null && used > 0
          ? `you use ${n(used)} now`
          : `${free.name} has ${n(free.accounts)}`,
    },
    ...(solo.features.autoReply
      ? [
          {
            bee: true,
            bold: "Worker Bee",
            rest: WORKER_BEE_LINE,
          },
        ]
      : []),
    {
      bee: false,
      bold: aboutReplies(solo),
      rest: `${free.name} has ${n(free.replies)}`,
    },
  ];
}

function teamTicks(
  team: Plan,
  free: Plan,
  sub: "invite" | "brands" | "follow_ups" | "leads",
  used: number | null,
): Tick[] {
  const bee: Tick = {
    bee: true,
    bold: `${team.features.autoReply ? "Worker Bee and " : ""}${n(team.replies)} replies a month`,
    rest: sub === "brands" ? "for all of them" : "for the whole team",
  };
  const accounts: Tick = {
    bee: false,
    bold: plural(team.accounts, "account", "accounts"),
    rest:
      sub === "brands"
        ? "across your businesses"
        : used !== null && used > 0
          ? `you use ${n(used)} now`
          : `${free.name} has ${n(free.accounts)}`,
  };
  const followUps: Tick = {
    bee: false,
    bold: "Follow-ups",
    rest:
      sub === "leads" ? "for people who went quiet" : "your own message to people who went quiet",
  };
  const leads: Tick = { bee: false, bold: "Leads and complaints flagged to you", rest: null };
  switch (sub) {
    case "invite":
      return [
        { bee: false, bold: "Your team", rest: "each person signs in as themselves" },
        accounts,
        bee,
      ];
    case "brands":
      return [
        {
          bee: false,
          bold:
            team.brands === null
              ? "More than one business"
              : `${plural(team.brands, "business", "businesses")}`,
          rest: "each with its own inbox and answers",
        },
        accounts,
        bee,
      ];
    case "follow_ups":
      return [followUps, leads, bee];
    case "leads":
      return [leads, followUps, bee];
  }
}

/** "Instagram and TikTok", "Instagram, TikTok and Threads". */
export function andList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** Pure: everything the pop-up says, for one version with what's known. */
export function popupContent(input: PopupInput): PopupContent {
  const { version, plans, trial, facts } = input;
  const trialDays = input.trialDays ?? TRIAL.days;
  const free = plans.free;
  const solo = plans.solo;
  const planId = offeredBy(version);
  const plan = plans[planId];
  const chargeOn =
    trial && input.timeZone
      ? chargeDay(
          firstChargeAt({ start: input.now, freeDays: trialDays, timeZone: input.timeZone }),
          input.timeZone,
        )
      : null;
  const pay = payWords(plan, free, trial, trialDays, chargeOn);
  const used = facts.connected.length > 0 ? facts.connected.length : null;
  const firstId = facts.connected[0];
  const first = firstId ? label(firstId) : null;
  const scan = facts.scan;
  const scanOn = scan ? label(scan.platform) : null;
  const pain = facts.pain;
  const keepFree = { label: `Keep ${free.name}`, kind: "close" as const };
  // The first box says the real state (QA, 25 Nov): never "Connected" with nothing connected.
  const accountBox: StripBox = first
    ? { title: first, text: "Connected", tone: "done", platform: firstId }
    : { title: "+ add", text: "Not connected", tone: "open" };
  const base = {
    plan: planId,
    countdown: popupCountdown(version, countdownOf(facts.openDms ?? [], input.now), solo.name),
    ticks:
      version.v === "team" ? teamTicks(plan, free, version.sub, used) : soloTicks(solo, free, used),
    note: pay.note,
    reminder: pay.reminder,
    cardLabel: pay.cardLabel,
    success: pay.success,
    planName: plan.name,
    price: pay.price,
    keep: keepFree,
    closable: true,
  };
  const roomLeft = (taken: number) => Math.max(0, solo.accounts - taken);
  const compareAccounts = `${free.name} covers ${plural(free.accounts, "account", "accounts")}. ${solo.name} covers ${n(solo.accounts)}.`;

  switch (version.v) {
    case "accounts": {
      const adding = version.platform ? label(version.platform) : null;
      const open = roomLeft(2);
      const buyers = scan && scan.buyers > 0 ? scan.buyers : 0;
      return {
        ...base,
        strip: [
          accountBox,
          { title: adding ?? "+", text: "Adding now", tone: "now", platform: version.platform },
          ...(open > 0
            ? [{ title: `+ ${n(open)} more`, text: "open", tone: "open" as const }]
            : []),
        ],
        headline: adding
          ? `Add ${adding} with ${solo.name}`
          : `Connect up to ${n(solo.accounts)} accounts with ${solo.name}`,
        sub: compareAccounts,
        honey:
          buyers > 0 && scanOn
            ? [
                { text: plural(buyers, "person", "people"), bold: true },
                {
                  text: ` wanted to buy on your ${scanOn} and got no answer. Don’t let ${adding ?? "your other accounts"} do the same.`,
                },
              ]
            : null,
      };
    }
    case "accounts_pick": {
      const names = version.picked.map(label);
      const open = roomLeft(names.length);
      return {
        ...base,
        strip: [
          { title: names[0]!, text: "Picked", tone: "done", platform: version.picked[0] },
          {
            title: andList(names.slice(1)),
            text: "Adding now",
            tone: "now",
            platform: version.picked[1],
          },
          ...(open > 0
            ? [{ title: `+ ${n(open)} more`, text: "open", tone: "open" as const }]
            : []),
        ],
        headline: `Connect ${andList(names)} with ${solo.name}`,
        sub: compareAccounts,
        honey: null,
        keep: { label: "Keep one", kind: "close" },
      };
    }
    case "worker_bee": {
      if (version.topic) {
        const t = TOPIC_WORDS[version.topic];
        const waiting = pain?.waiting ?? 0;
        return {
          ...base,
          strip: [
            { title: "You", text: "approve each reply", tone: "done" },
            { title: t.label, text: "Turning on", tone: "now" },
            { title: "Complaints", text: "Ask me first", tone: "open" },
          ],
          headline: `Let Worker Bee answer ${t.phrase}`,
          sub: `On ${free.name} every reply waits for your OK. On ${solo.name}, you choose which ones Worker Bee answers.`,
          honey:
            waiting > 0
              ? [
                  { text: plural(waiting, "message", "messages"), bold: true },
                  { text: ` ${waiting === 1 ? "is" : "are"} waiting for your OK right now.` },
                ]
              : null,
        };
      }
      const locked = scan?.lockedDms ?? 0;
      return {
        ...base,
        strip: [
          { title: "You", text: "approve each reply", tone: "done" },
          { title: "Worker Bee", text: "Turning on", tone: "now", bee: true },
          { title: "Asks you", text: "when unsure", tone: "open" },
        ],
        headline: `Turn on Worker Bee with ${solo.name}`,
        sub: `On ${free.name} you approve every reply. On ${solo.name}, Worker Bee answers regular questions for you.`,
        honey:
          locked > 0 && scanOn
            ? [
                { text: plural(locked, "DM", "DMs"), bold: true },
                {
                  text: ` on your ${scanOn} went past Meta’s 24-hour window with no reply. Worker Bee answers inside it, day or night.`,
                },
              ]
            : null,
        keep: { label: "Ask me first for now", kind: "close" },
      };
    }
    case "replies": {
      const u = facts.usage;
      const allowance = u?.allowance ?? free.replies;
      const usedReplies = u ? u.used : version.level === "out" ? allowance : null;
      const perDay = pain?.perDay ?? 0;
      const waiting = pain?.waiting ?? 0;
      const strip: StripBox[] = [
        {
          title: usedReplies !== null ? `${n(usedReplies)} of ${n(allowance)}` : n(allowance),
          text: usedReplies !== null ? "used" : `on ${free.name}`,
          tone: "done",
        },
        { title: n(solo.replies), text: `on ${solo.name}`, tone: "now" },
        ...(u ? [{ title: "Resets", text: u.resetsOn, tone: "open" as const }] : []),
      ];
      const day: Seg[] =
        perDay >= 1
          ? [{ text: `~${n(perDay)} messages a day`, bold: true }, { text: " from customers." }]
          : [];
      if (version.level === "out") {
        const tail: Seg[] =
          waiting > 0
            ? [
                { text: day.length ? " " : "" },
                { text: n(waiting), bold: true },
                { text: ` ${waiting === 1 ? "is" : "are"} waiting for a reply right now.` },
              ]
            : [];
        const honey = [...day, ...tail];
        return {
          ...base,
          strip,
          headline: `Keep Waggle answering with ${solo.name}`,
          sub: `${free.name} has ${n(free.replies)} replies a month. ${solo.name} has about ${n(solo.replies)}.`,
          honey: honey.length ? honey : null,
          keep: { label: "Answer them myself", kind: "inbox" },
          closable: false,
        };
      }
      const left = u ? Math.max(0, u.allowance - u.used) : null;
      const daysLeft = left !== null && perDay >= 1 ? Math.max(1, Math.ceil(left / perDay)) : null;
      return {
        ...base,
        strip,
        headline: `Get about ${n(solo.replies)} replies a month with ${solo.name}`,
        sub: u
          ? `You’ve used ${n(u.used)} of your ${n(u.allowance)} ${free.name} replies this month.`
          : `${free.name} has ${n(free.replies)} replies a month. ${solo.name} has about ${n(solo.replies)}.`,
        honey:
          daysLeft !== null
            ? [
                ...day,
                { text: ` At that pace you run out in about ${plural(daysLeft, "day", "days")}.` },
              ]
            : null,
      };
    }
    case "idle": {
      const name = version.platform ? label(version.platform) : null;
      const open = roomLeft(1);
      return {
        ...base,
        strip: [
          {
            title: name ?? "Your account",
            text: "Disconnected",
            tone: "done",
            platform: version.platform,
          },
          { title: "Reconnect", text: `with ${solo.name}`, tone: "now" },
          ...(open > 0
            ? [{ title: `+ ${n(open)} more`, text: "open", tone: "open" as const }]
            : []),
        ],
        headline: name ? `Reconnect ${name} with ${solo.name}` : `Stay connected with ${solo.name}`,
        sub: `${free.name} disconnects accounts after 30 days without a sign-in.`,
        honey: null,
      };
    }
    case "team": {
      const team = plan;
      const both = `${free.name} and ${solo.name}`;
      switch (version.sub) {
        case "invite":
          return {
            ...base,
            strip: [
              { title: "You", text: "Owner", tone: "done" },
              { title: "+ Teammate", text: "Inviting", tone: "now" },
              { title: "+ more", text: "seats", tone: "open" },
            ],
            headline: `Invite your team with ${team.name}`,
            sub: `${both} are just you. ${team.name} adds the people you work with.`,
            honey: null,
          };
        case "brands":
          return {
            ...base,
            strip: [
              { title: facts.brandName ?? "Your business", text: "Your business", tone: "done" },
              { title: "+ Business", text: "Adding now", tone: "now" },
              { title: "+ more", text: "open", tone: "open" },
            ],
            headline: `Add another business with ${team.name}`,
            sub: `${both} cover 1 business. ${team.name} has room for more.`,
            honey: null,
          };
        case "follow_ups":
          return {
            ...base,
            strip: [
              { title: "Asked price", text: "Mon", tone: "done" },
              { title: "Went quiet", text: "3 days", tone: "open" },
              { title: "Follow-up", text: "sent for you", tone: "now" },
            ],
            headline: `Follow up with quiet leads on ${team.name}`,
            sub: `${both} don’t follow up. ${team.name} checks in on people who went quiet.`,
            honey: null,
          };
        case "leads":
          return {
            ...base,
            strip: [
              { title: "Question", text: "answered", tone: "done" },
              { title: "Buyer", text: "flagged to you", tone: "now" },
              { title: "Complaint", text: "flagged", tone: "open" },
            ],
            headline: `See your hottest leads first with ${team.name}`,
            sub: `${team.name} flags buyers and complaints so you see them before anything else.`,
            honey: null,
          };
      }
    }
    case "try": {
      const waiting = pain?.waiting ?? 0;
      if (version.sub === "banner") {
        const extra = Math.max(0, solo.accounts - (used ?? 1));
        return {
          ...base,
          strip: [
            accountBox,
            {
              title: "Worker Bee",
              text: trial
                ? trialDays === TRIAL.days
                  ? "First month free"
                  : `${trialDays} days free`
                : `on ${solo.name}`,
              tone: "now",
              bee: true,
            },
            ...(extra > 0
              ? [{ title: `+ ${n(extra)}`, text: "accounts", tone: "open" as const }]
              : []),
          ],
          headline: trial
            ? tryHeadline(solo, trialDays)
            : `Let Worker Bee answer with ${solo.name}`,
          sub: `Worker Bee ${WORKER_BEE_LINE}.`,
          honey:
            waiting > 0
              ? [
                  { text: plural(waiting, "message", "messages"), bold: true },
                  { text: ` ${waiting === 1 ? "is" : "are"} waiting for your OK right now.` },
                ]
              : null,
        };
      }
      const sent = scan ? scan.answeredDms + scan.answeredComments : 0;
      const locked = scan?.lockedDms ?? 0;
      const answered: Seg[] = [];
      if (scan && sent > 0) {
        const parts: Seg[][] = [];
        if (scan.answeredDms > 0)
          parts.push([{ text: plural(scan.answeredDms, "DM", "DMs"), bold: true }]);
        if (scan.answeredComments > 0) {
          parts.push([{ text: plural(scan.answeredComments, "comment", "comments"), bold: true }]);
        }
        answered.push({ text: "You answered the " }, ...parts[0]!);
        if (parts[1]) answered.push({ text: " and " }, ...parts[1]);
        answered.push({ text: " you could." });
      }
      const lockedSegs: Seg[] =
        locked > 0
          ? [
              { text: answered.length ? " " : "" },
              { text: plural(locked, "DM", "DMs"), bold: true },
              {
                text: ` ${locked === 1 ? "was" : "were"} already locked by Meta. Worker Bee keeps that from happening again.`,
              },
            ]
          : [];
      const honey = [...answered, ...lockedSegs].filter((s) => s.text !== "");
      return {
        ...base,
        strip: [
          accountBox,
          ...(sent > 0
            ? [{ title: plural(sent, "reply", "replies"), text: "sent", tone: "done" as const }]
            : []),
          { title: "Worker Bee", text: "Next", tone: "now", bee: true },
        ],
        headline: "You’re set up. Want Worker Bee to take it from here?",
        sub: `On ${free.name} you approve every reply. On ${solo.name}, Worker Bee answers regular questions for you, day or night.`,
        honey: honey.length ? honey : null,
      };
    }
  }
}
