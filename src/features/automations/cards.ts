import type { ChatFlow, CommentAutomation, Sequence } from "@/lib/social/types";
import { canDm } from "./comment-dm";
import { holdKey, holdNote, type Hold, type HoldKind, type HoldNote } from "./holds";
import {
  asksFor,
  suggestAutomations,
  suggestionAutomation,
  SUGGESTION_WORD,
  type OneAnswerKind,
  type OwnerAnswer,
} from "./suggestions";

// Teach Waggle → Automations without tabs (board "RAutomationsNoTabs", approved 10 Dec, part 1):
// every automation of every kind as one card in "My automations", named by what it does; the
// chat area's goal cards and Inbox suggestions; the "Build one step by step" kinds. Pure, tested.

/** The editors that exist today (the old tabs), plus the follow-ups card. */
export type EditorKind = "comment" | "flow" | "link" | "sequence" | "followups";

/** One automation as a card. `key` is unique across kinds ("comment:<id>"). */
export interface AutomationCard {
  key: string;
  kind: Exclude<EditorKind, "followups">;
  id: string;
  name: string;
  on: boolean;
  /** Not on: "off", "paused" or "draft" (Zernio's own state), for the small line. */
  state: "on" | "off" | "paused" | "draft";
  /** What it does, in one plain line. */
  line: string;
  /** Results from what Zernio returns today ("38 sent", "9 tapped the link"); never invented. */
  results: { n: number; label: string }[];
  /** "This post · this week: 18 sent · last 2 h ago" (comment automations' run logs). */
  week: string | null;
  platforms: string[];
  /** A link or QR code's chat link. */
  link?: string;
  /**
   * Part 3 (decisions 11–13): Waggle switched it off for a while ("Paused: Instagram
   * disconnected · Reconnect"); null when it didn't.
   */
  hold: HoldNote | null;
}

/** "BOOK", "BOOK or MENU", "BOOK, MENU or PRICE". */
export function wordsList(words: string[]): string {
  const w = words.map((x) => x.trim()).filter(Boolean);
  if (w.length <= 1) return w[0] ?? "";
  return `${w.slice(0, -1).join(", ")} or ${w[w.length - 1]}`;
}

/** Pure: a comment automation's plain line ("Anyone who comments BOOK on any post gets your message."). */
export function commentLine(
  a: Pick<CommentAutomation, "trigger" | "keywords" | "platformPostId" | "platform" | "dmMessage">,
): string {
  const gets = canDm(a.platform) && a.dmMessage ? "gets your message" : "gets your public reply";
  if (a.trigger === "story_mention") {
    return `When someone mentions you in their story, they get your message.`;
  }
  const words = wordsList(a.keywords);
  if (a.trigger === "story_reply") {
    return `Anyone who replies to your story${words ? ` with ${words}` : ""} ${gets}.`;
  }
  if (a.trigger === "live_comment") {
    return `Anyone who comments${words ? ` ${words}` : ""} during your live ${gets}.`;
  }
  const where = a.platformPostId ? "on one post" : "on any post";
  return `Anyone who comments${words ? ` ${words}` : ""} ${where} ${gets}.`;
}

const stateOf = (status: "draft" | "active" | "paused"): AutomationCard["state"] =>
  status === "active" ? "on" : status;

/** Pure: today's automations, of every kind, as cards (comment, chat flow, link, sequence). */
export function toCards(input: {
  comments: CommentAutomation[];
  weekLines?: Record<string, string>;
  flows: ChatFlow[];
  links: ChatFlow[];
  sequences: Sequence[];
  /** Comment automations made in the chat and never turned on (part 2). */
  drafts?: ReadonlySet<string>;
  /** Part 3: Waggle's holds by card key ("comment:<id>"). */
  holds?: ReadonlyMap<string, readonly Pick<Hold, "reason" | "fact">[]>;
}): AutomationCard[] {
  const cards: AutomationCard[] = [];
  const held = (kind: HoldKind, id: string, on: boolean, platform: string) => {
    const note = on ? null : holdNote(input.holds?.get(holdKey(kind, id)) ?? [], platform);
    return { hold: note, ...(note ? { state: "paused" as const } : {}) };
  };
  for (const a of input.comments) {
    const results = [{ n: a.stats.dmsSent || a.stats.triggered, label: "sent" }];
    if (a.stats.linkClicks) results.push({ n: a.stats.linkClicks, label: "tapped the link" });
    if (a.stats.dmsFailed) results.push({ n: a.stats.dmsFailed, label: "couldn't be sent" });
    cards.push({
      key: `comment:${a.id}`,
      kind: "comment",
      id: a.id,
      name: a.name,
      on: a.isActive,
      state: a.isActive ? "on" : input.drafts?.has(a.id) ? "draft" : "off",
      line: commentLine(a),
      results,
      week: input.weekLines?.[a.id] ?? null,
      platforms: [a.platform],
      ...held("comment", a.id, a.isActive, a.platform),
    });
  }
  for (const f of input.flows) {
    cards.push({
      key: `flow:${f.id}`,
      kind: "flow",
      id: f.id,
      name: f.name,
      on: f.status === "active",
      state: stateOf(f.status),
      line: "A short conversation that runs on its own, then hands over to you.",
      results: [
        { n: f.started, label: "started" },
        { n: f.completed, label: "finished" },
      ],
      week: null,
      platforms: [f.platform],
      ...held("flow", f.id, f.status === "active", f.platform),
    });
  }
  for (const l of input.links) {
    cards.push({
      key: `link:${l.id}`,
      kind: "link",
      id: l.id,
      name: l.name,
      on: l.status === "active",
      state: stateOf(l.status),
      line: "Opens a chat with you and starts a short conversation.",
      results: [
        { n: l.started, label: "started" },
        { n: l.completed, label: "finished" },
      ],
      week: null,
      platforms: [l.platform],
      link: l.description,
      ...held("flow", l.id, l.status === "active", l.platform),
    });
  }
  for (const s of input.sequences) {
    cards.push({
      key: `sequence:${s.id}`,
      kind: "sequence",
      id: s.id,
      name: s.name,
      on: s.status === "active",
      state: stateOf(s.status),
      line: `Timed follow-up messages to the people you add: ${s.steps} ${s.steps === 1 ? "message" : "messages"}.`,
      results: [
        { n: s.enrolled, label: "in it" },
        { n: s.completed, label: "finished" },
        { n: s.exited, label: "stopped" },
      ],
      week: null,
      platforms: [s.platform],
      ...held("sequence", s.id, s.status === "active", s.platform),
    });
  }
  return cards;
}

/**
 * Pure: how many automations are on, every kind (links are chat flows) and following up quiet
 * leads: "Automations · 5 on" in the avatar menu and on Teach → Overview (board
 * "RAutomationsPage", 11 Dec). The same count as My automations' On filter.
 */
export function automationsOnCount(input: {
  comments: Pick<CommentAutomation, "isActive">[];
  flows: Pick<ChatFlow, "status">[];
  sequences: Pick<Sequence, "status">[];
  followupsOn: boolean;
}): number {
  return (
    input.comments.filter((a) => a.isActive).length +
    input.flows.filter((f) => f.status === "active").length +
    input.sequences.filter((s) => s.status === "active").length +
    (input.followupsOn ? 1 : 0)
  );
}

/** Pure: "5 on" (the count beside Automations). */
export const onCountLabel = (n: number) => `${n} on`;

/** Pure: the follow-ups card's line (board words). */
export const followupsLine = (waitHours: number) =>
  `When a lead stops answering for ${waitHours} ${waitHours === 1 ? "hour" : "hours"}, Waggle sends your follow-up once.`;

/** "drafts": made in the chat and never turned on (Walter's Drafts, part 2). */
export type Filter = "all" | "on" | "off" | "drafts";

/** Pure: a filter's word ("All", "On", "Off", "Drafts"). */
export const filterLabel = (f: Filter): string =>
  f === "all" ? "All" : f === "on" ? "On" : f === "off" ? "Off" : "Drafts";

/** Pure: the filters offered (Drafts only when there are some). */
export const filtersFor = (counts: Record<Filter, number>): readonly Filter[] =>
  counts.drafts > 0 ? ["all", "on", "off", "drafts"] : ["all", "on", "off"];

/** Pure: All N / On N / Off N / Drafts N, the follow-ups card included when it's shown. */
export function filterCounts(
  cards: { on: boolean; state?: AutomationCard["state"] }[],
  followups: { on: boolean } | null,
): Record<Filter, number> {
  const all: { on: boolean; state?: AutomationCard["state"] }[] = [
    ...cards,
    ...(followups ? [followups] : []),
  ];
  const on = all.filter((c) => c.on).length;
  const drafts = all.filter((c) => !c.on && c.state === "draft").length;
  return { all: all.length, on, off: all.length - on - drafts, drafts };
}

/** Pure: whether a card shows under a filter. */
export const passes = (filter: Filter, on: boolean, draft = false) =>
  filter === "all" || (filter === "on" ? on : filter === "drafts" ? !on && draft : !on && !draft);

/** Where a goal card or a step-by-step kind goes: an editor here, or a page elsewhere. */
export type Opens = { editor: EditorKind } | { href: string };

/** "Or pick a goal" (Walter's B1): each opens the closest editor that exists today, empty. */
export const GOALS: { key: string; title: string; team?: boolean; opens: Opens }[] = [
  { key: "comment_word", title: "Comment a word, get a DM", opens: { editor: "comment" } },
  { key: "bookings", title: "Bookings by message", opens: { editor: "flow" } },
  { key: "qr", title: "QR code for your counter", opens: { editor: "link" } },
  // A giveaway word lives on one post: the post composer's comment word (round 2, part C).
  { key: "giveaway", title: "Giveaway", opens: { href: "/posts?new=1" } },
  { key: "welcome", title: "Welcome new customers", opens: { editor: "sequence" } },
  { key: "followups", title: "Follow up quiet leads", team: true, opens: { editor: "followups" } },
];

/** Pure: where a goal card goes (null for an unknown key). */
export const goalOpens = (key: string): Opens | null =>
  GOALS.find((g) => g.key === key)?.opens ?? null;

/** "Build one step by step" (board 3b): the 4 kinds of the old tabs, one line each. */
export const BUILD_KINDS: {
  editor: Exclude<EditorKind, "followups">;
  title: string;
  line: string;
}[] = [
  {
    editor: "comment",
    title: "Comment to DM",
    line: "Someone comments a word, they get a message.",
  },
  { editor: "flow", title: "Chat flow", line: "A few questions and buttons in DMs." },
  { editor: "sequence", title: "Sequence", line: "Messages sent over days, stop when they reply." },
  { editor: "link", title: "Link or QR code", line: "A link or code that opens a chat with you." },
];

/** A comment-to-DM editor's starting values (an Inbox suggestion). */
export interface CommentDraft {
  name: string;
  keywords: string[];
  matchMode: "exact" | "contains" | "word";
  dmMessage: string;
}

/** One "From your Inbox this week" row: a real count, or none. */
export interface InboxSuggestion {
  key: string;
  title: string;
  /** "14 asked", "22 comments"; null when there's no real count. */
  chip: string | null;
  draft: CommentDraft | null;
}

/** A message of the last 7 days, as counted here (its text is never logged or kept). */
export interface WeekMessage {
  text: string;
  kind: string;
  category: string | null;
  sender: string;
}

/**
 * Pure: "From your Inbox this week", only from what the app has. (1) The business type's one
 * answer (the menu, to book…) when people asked for it this week, the owner's checked Business
 * info has the answer, and no automation listens for its word yet (the same rules and words as
 * setup's suggestions, `suggestAutomations`). (2) "Turn a comment word into a DM" when comments
 * came in this week and no comment automation exists yet. Counts are people (one sender asking
 * twice counts once) and comments.
 */
export function inboxSuggestions(input: {
  messages: WeekMessage[];
  kind: OneAnswerKind;
  businessType: string | null;
  answer: OwnerAnswer;
  /** A connected Instagram or Facebook account (DMs); null: none. */
  dmPlatform: string | null;
  /** Comment automations already set up. */
  existing: Pick<CommentAutomation, "keywords">[];
}): InboxSuggestion[] {
  const out: InboxSuggestion[] = [];
  const real = input.messages.filter((m) => m.category !== "spam");
  const asked = new Set(real.filter((m) => asksFor(input.kind, m.text)).map((m) => m.sender));
  const word = SUGGESTION_WORD[input.kind];
  const taken = input.existing.some((a) =>
    a.keywords.some((k) => k.trim().toLowerCase() === word.toLowerCase()),
  );
  if (input.dmPlatform && asked.size > 0 && !taken) {
    const screen = suggestAutomations({
      platform: input.dmPlatform,
      businessType: input.businessType,
      // Not a quiet account here, no story row, no prices line: only the one-answer row.
      messages: Number.MAX_SAFE_INTEGER,
      asks: asked.size,
      priceAsks: 0,
      pricePosts: 0,
      storyMentions: 0,
      answer: input.answer,
      businessName: null,
    });
    const row = screen?.suggestions.find((s) => s.kind === input.kind);
    const auto = row ? suggestionAutomation({ kind: row.kind, message: row.message }, "") : null;
    if (row && auto) {
      out.push({
        key: `answer:${row.kind}`,
        title: row.title,
        chip: `${asked.size} asked`,
        draft: {
          name: auto.name,
          keywords: auto.keywords,
          matchMode: auto.matchMode,
          dmMessage: row.message,
        },
      });
    }
  }
  const comments = real.filter((m) => m.kind === "comment").length;
  if (input.dmPlatform && comments > 0 && input.existing.length === 0) {
    out.push({
      key: "comment_word",
      title: "Turn a comment word into a DM",
      chip: `${comments} ${comments === 1 ? "comment" : "comments"}`,
      draft: null,
    });
  }
  return out;
}
