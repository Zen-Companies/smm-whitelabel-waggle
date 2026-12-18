import { messageWords, reasonChip } from "@/features/approvals";
import { areInLine } from "@/features/setup";
import { platformLabel } from "@/lib/social/platforms";
import type { TodayData } from "./data";
import type { ReadyItem } from "./ready-list";
import { firstName, leadsLine, onlyYouLine, shortAgo, sinceYesterdayLine } from "./today";

// What Today shows, worked out from what it loaded (T71; HIG part 2, 8 Dec; Walter's Today, 5 Dec).
// Pure: the website's Today and the phone app's both lay out from this. Apart from today.ts, which
// the browser also loads.

/** Rows shown in Ready to send and Only you can answer before "See all". */
export const SHOWN = 8;

const KIND_WORD: Record<string, string> = {
  dm: "DM",
  comment: "comment",
  review: "review",
  call: "call",
};

const where = (platform: string, kind: string) =>
  `${platformLabel(platform)} ${KIND_WORD[kind] ?? ""}`.trim();

export type OnlyYouRow = {
  itemId: string;
  platform: string;
  name: string;
  chip: string;
  text: string;
  ago: string;
};

/** One of Today's tiles, as a phone's grouped-list row: the words, the count, ›. */
export type PhoneRow = {
  href: string;
  title: string;
  count: number;
  line?: string;
  strong?: boolean;
};

export interface TodayLayoutInput {
  data: TodayData;
  now: Date;
  /** The viewer's full name, from their login. */
  fullName: unknown;
  /** QUIET_PATH_ENABLED. */
  quietPath: boolean;
  /** What Waggle did today; loaded only when todayNeedsActivity(). */
  activity: number;
  /** Walter's Today only (todayIsWalter()). */
  postsThisWeek: number;
  priceTip: string | null;
}

/** Nothing to approve and nothing for the owner, with an account connected. */
export function todayNeedsActivity(data: TodayData): boolean {
  return data.accounts.length > 0 && data.ready.length === 0 && data.onlyYou.length === 0;
}

/** Walter's Today (combined onboarding, part 2, approved 5 Dec): the switch on and connected. */
export function todayIsWalter(data: TodayData, quietPath: boolean): boolean {
  return quietPath && data.accounts.length > 0;
}

export type TodayLayout = ReturnType<typeof todayLayout>;

/** Today, the home (T71, design "1 · Today"). */
export function todayLayout(input: TodayLayoutInput) {
  const { data, now } = input;
  const chips = data.onlyYou.map((e) => reasonChip(e));
  const name = firstName(input.fullName);

  const onlyYouRows: OnlyYouRow[] = data.onlyYou.slice(0, SHOWN).map((e, i) => ({
    itemId: e.itemId,
    platform: e.platform,
    name: e.authorName ?? "Someone",
    chip: chips[i],
    text: e.text.trim() ? `"${e.text}"` : messageWords(e.text, e.attachments ?? []),
    ago: shortAgo(e.receivedAt, now),
  }));

  const ready: ReadyItem[] = data.ready.slice(0, SHOWN).flatMap((e) =>
    e.draft
      ? [
          {
            itemId: e.itemId,
            draftId: e.draft.id,
            name: e.authorName ?? "Someone",
            platform: e.platform,
            where: where(e.platform, e.kind),
            ago: shortAgo(e.receivedAt, now),
            text: e.text,
            media: messageWords(e.text, e.attachments ?? []),
            reply: e.draft.editedBody ?? e.draft.body,
            source: e.draft.facts[0] ?? null,
          },
        ]
      : [],
  );

  const noAccounts = data.accounts.length === 0;
  const nothingWaiting = data.ready.length === 0 && data.onlyYou.length === 0;
  const quietWeek = data.week.answered === 0 && data.week.leads === 0 && data.week.spamHidden === 0;

  // Connected, but nothing has happened yet (approved 16 Nov, state A2): no tiles of zeros.
  const quiet =
    !noAccounts &&
    nothingWaiting &&
    input.activity === 0 &&
    data.answeredOnItsOwn === 0 &&
    data.newLeads.length === 0 &&
    quietWeek;

  const watching = [
    ...new Set(data.accounts.filter((a) => a.working).map((a) => platformLabel(a.platform))),
  ];

  // Combined onboarding, part 2 (approved 5 Dec): Walter's Today for the content area. His three
  // tiles, the top reply with Approve and send, and the prices tip when people asked about price
  // and Waggle doesn't know them.
  const walter = todayIsWalter(data, input.quietPath);
  const areIn = walter ? areInLine(watching) : null;

  // HIG part 2 (approved 8 Dec, "Today as one grouped list"): on a phone the tiles are rows of
  // one grouped panel (hairlines, count, ›). The computer keeps the tiles.
  const phoneRows: PhoneRow[] = walter
    ? [
        { href: "/inbox", title: "New messages", count: data.ready.length + data.onlyYou.length },
        { href: "#ready", title: "Drafts to approve", count: data.ready.length, strong: true },
        { href: "/posts", title: "Posts this week", count: input.postsThisWeek },
      ]
    : quiet
      ? []
      : [
          {
            href: "/contacts/leads",
            title: "New leads",
            line: leadsLine(data.newLeads),
            count: data.newLeads.length,
          },
          {
            href: "#ready",
            title: "Ready to send",
            line: data.ready.length
              ? "Replies Waggle wrote from your answers. Read, tap Send, done."
              : "Nothing waiting. Waggle sent what it could.",
            count: data.ready.length,
            strong: data.ready.length > 0,
          },
          {
            href: "#only-you",
            title: "Only you can answer",
            line: onlyYouLine(chips),
            count: data.onlyYou.length,
          },
        ];

  return {
    /** What fills the page: one next step, Waggle ready, all caught up, or what's waiting. */
    state: noAccounts
      ? ("no-accounts" as const)
      : quiet
        ? ("quiet" as const)
        : nothingWaiting
          ? ("caught-up" as const)
          : ("waiting" as const),
    walter,
    name,
    /** The line under the greeting; none with nothing connected. */
    line: noAccounts
      ? null
      : areIn
        ? areIn
        : quiet
          ? "Waggle is ready. Nothing has come in yet."
          : sinceYesterdayLine(data.answeredOnItsOwn, data.newLeads.length),
    /** "See everything Waggle did". */
    seeEverything: !noAccounts && !quiet,
    watching,
    phoneRows,
    /** Walter's third tile. */
    postsThisWeek: walter ? input.postsThisWeek : 0,
    priceTip: walter ? input.priceTip : null,
    ready: {
      items: walter ? ready.slice(0, 1) : ready,
      more: Math.max(0, data.ready.length - (walter ? 1 : ready.length)),
      sendLabel: walter ? "Approve and send" : "Send",
    },
    onlyYou: { rows: onlyYouRows, count: data.onlyYou.length, line: onlyYouLine(chips) },
    teachLine: data.gaps.length
      ? `${data.gaps.length} ${data.gaps.length === 1 ? "question" : "questions"} to answer, in Your week.`
      : "Your answers cover what people ask.",
    accounts: data.accounts,
    nextPost: data.nextPost,
  };
}
