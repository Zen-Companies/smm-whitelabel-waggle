// Quiet accounts, part 1 (board "Quiet accounts: the whole flow", approved 4 Dec): Worker Bee's 3
// questions while Waggle reads, the guess when "want most" is skipped, when the results may show,
// and the sort after the read (busy, quiet or new). The data picks the first screen; the answer
// picks the words. Pure, tested; client-safe.

import { z } from "zod";
import { PLATFORM_IDS, PLATFORMS } from "@/lib/social/platforms";
import type { ListingHold } from "@/features/knowledge-base/listing-hold";

export const READ_QUESTION_KEYS = ["want", "often", "reach"] as const;
export type ReadQuestionKey = (typeof READ_QUESTION_KEYS)[number];

/** The owner tag: what they want most, and the words the quiet path uses. */
export const READ_TAGS = ["engagement", "brand", "replies"] as const;
export type ReadTag = (typeof READ_TAGS)[number];

export interface ReadQuestion {
  key: ReadQuestionKey;
  title: string;
  options: readonly { value: string; label: string }[];
}

/** The board's 3 questions, in order, with their chips. */
export const READ_QUESTIONS: readonly ReadQuestion[] = [
  {
    key: "want",
    title: "What do you want most from your socials?",
    options: [
      { value: "engagement", label: "More people engaging with my posts" },
      { value: "brand", label: "More people knowing my brand" },
      { value: "replies", label: "Never missing a message" },
    ],
  },
  {
    key: "often",
    title: "How often do you post now?",
    options: [
      { value: "rarely", label: "Rarely" },
      { value: "weekly", label: "About weekly" },
      { value: "most_days", label: "Most days" },
    ],
  },
  {
    key: "reach",
    title: "Who do you most want to reach?",
    options: [
      { value: "know_us", label: "People who already know us" },
      { value: "nearby", label: "New people nearby" },
      { value: "online", label: "New people online" },
    ],
  },
];

export const ANSWER_STATES = ["answered", "skipped", "guessed"] as const;
export type AnswerState = (typeof ANSWER_STATES)[number];

export interface ReadAnswer {
  /** The chip's value; null when skipped. */
  value: string | null;
  state: AnswerState;
  /** ISO time it was saved. */
  at: string;
}
export type ReadAnswers = Partial<Record<ReadQuestionKey, ReadAnswer>>;

const questionOf = (key: ReadQuestionKey): ReadQuestion =>
  READ_QUESTIONS.find((q) => q.key === key) as ReadQuestion;

const isOption = (key: ReadQuestionKey, value: string): boolean =>
  questionOf(key).options.some((o) => o.value === value);

/** One tap from the reading screen: a chip (value) or Skip (null). */
export const answerInputSchema = z
  .object({
    question: z.enum(READ_QUESTION_KEYS),
    value: z.string().max(40).nullable(),
  })
  .refine((a) => a.value === null || isOption(a.question, a.value), {
    message: "not one of the question's chips",
    path: ["value"],
  });
export type AnswerInput = z.infer<typeof answerInputSchema>;

const storedAnswer = z.object({
  value: z.string().nullable(),
  state: z.enum(ANSWER_STATES),
  at: z.string(),
});

/** Pure: what's saved on the business (tenants.read_answers), the bad parts left out. */
export function parseReadAnswers(json: unknown): ReadAnswers {
  const out: ReadAnswers = {};
  if (!json || typeof json !== "object" || Array.isArray(json)) return out;
  const raw = json as Record<string, unknown>;
  for (const key of READ_QUESTION_KEYS) {
    const a = storedAnswer.safeParse(raw[key]);
    if (!a.success) continue;
    // A value that isn't one of the chips is dropped (a skipped one keeps null).
    if (a.data.value !== null && !isOption(key, a.data.value)) continue;
    out[key] = a.data;
  }
  return out;
}

/** Pure: the answers with one tap saved (a later tap on the same question replaces it). */
export function withAnswer(answers: ReadAnswers, input: AnswerInput, at: Date): ReadAnswers {
  return {
    ...answers,
    [input.question]: {
      value: input.value,
      state: input.value === null ? "skipped" : "answered",
      at: at.toISOString(),
    },
  };
}

/** The question to show next (the first with nothing saved), or null once all 3 are done. */
export function nextQuestion(answers: ReadAnswers): ReadQuestionKey | null {
  return READ_QUESTION_KEYS.find((k) => !answers[k]) ?? null;
}

/** All 3 answered, skipped or guessed. */
export const questionsOver = (answers: ReadAnswers): boolean => nextQuestion(answers) === null;

/** The owner tapped at least one chip or Skip (they're with the questions, not ignoring them). */
export const questionsTouched = (answers: ReadAnswers): boolean =>
  READ_QUESTION_KEYS.some(
    (k) => answers[k]?.state === "answered" || answers[k]?.state === "skipped",
  );

/** What the account shows, for the guess. Null: not known. */
export interface AccountSignals {
  postsFound: number | null;
  /** Comments and DMs found in the last 30 days. */
  messagesFound: number;
  followers: number | null;
}

/** Posts in 30 days that count as posting about weekly. */
export const WEEKLY_POSTS = 4;
/** Fewer followers than this: few people know the page yet. */
export const FEW_FOLLOWERS = 100;

/**
 * Pure: the tag when "want most" was skipped or never answered (board: "guessed from the account
 * (how often they post, messages, followers) … Default: engagement"). In order: "New people
 * nearby" for reach tags brand (the board's brand row); a page that already gets messages wants
 * them all answered (replies); a page few people follow wants to be known (brand); a page that
 * posts but gets few messages, and everything else, wants people talking (engagement).
 */
export function guessWant(account: AccountSignals, reach: string | null = null): ReadTag {
  if (reach === "nearby") return "brand";
  if (account.messagesFound >= QUIET_LINE) return "replies";
  if (account.followers !== null && account.followers < FEW_FOLLOWERS) return "brand";
  return "engagement";
}

const isTag = (v: unknown): v is ReadTag =>
  typeof v === "string" && (READ_TAGS as readonly string[]).includes(v);

/** Pure: the tag for the words, and whether it was guessed (the screen then offers Change). */
export function wantTag(
  answers: ReadAnswers,
  account: AccountSignals,
): { tag: ReadTag; guessed: boolean } {
  const want = answers.want;
  if (want?.state === "answered" && isTag(want.value)) return { tag: want.value, guessed: false };
  if (want?.state === "guessed" && isTag(want.value)) return { tag: want.value, guessed: true };
  return { tag: guessWant(account, answers.reach?.value ?? null), guessed: true };
}

/**
 * Pure: the answers with "want most" saved as guessed, when it wasn't answered. Null when there's
 * nothing to save (answered, or already guessed).
 */
export function withGuessedWant(
  answers: ReadAnswers,
  account: AccountSignals,
  at: Date,
): ReadAnswers | null {
  const state = answers.want?.state;
  if (state === "answered" || state === "guessed") return null;
  return {
    ...answers,
    want: {
      value: guessWant(account, answers.reach?.value ?? null),
      state: "guessed",
      at: at.toISOString(),
    },
  };
}

// --- The sort after the read -------------------------------------------------------------------

/** 5+ messages (comments and DMs) in 30 days: busy. The board's starting line, checked later. */
export const QUIET_LINE = 5;

export const READ_PATHS = ["busy", "quiet", "new"] as const;
export type ReadPath = (typeof READ_PATHS)[number];
export const isReadPath = (v: unknown): v is ReadPath =>
  typeof v === "string" && (READ_PATHS as readonly string[]).includes(v);

/**
 * Pure: the board's "Which path" table. The data picks the first screen: 5+ messages (comments
 * and DMs found in 30 days) is busy, as today; fewer is quiet; nothing at all (no messages and no
 * posts of their own, or posts not known) or a read that failed is "new" (the quiet path with
 * "Let's start your page" words). The answer picks the words: `want`, else engagement.
 */
export function choosePath(input: {
  messages: number;
  postsFound: number | null;
  readOk: boolean;
  want: ReadTag | null;
}): { path: ReadPath; tag: ReadTag } {
  const tag = input.want ?? "engagement";
  if (!input.readOk) return { path: "new", tag };
  if (input.messages >= QUIET_LINE) return { path: "busy", tag };
  if (input.messages === 0 && !input.postsFound) return { path: "new", tag };
  return { path: "quiet", tag };
}

/**
 * Onboarding fix 4 (board "Fix 4", approved 4 Dec): the read doesn't know the messages: Instagram
 * kept them private and the owner hasn't chosen "Carry on with comments only", or access came on
 * and the same read is reading them now.
 */
export function messagesUnknown(p: {
  platform: string;
  dmAccessMissing: boolean;
  commentsOnly?: boolean;
  messagesRereading?: boolean;
}): boolean {
  if (p.messagesRereading) return true;
  return p.platform === "instagram" && p.dmAccessMissing && !p.commentsOnly;
}

/**
 * Pure: the sort waits (no busy, quiet or new yet) while the messages are unknown and the comments
 * alone don't make the page busy: a busy inbox must never be called quiet on comments alone.
 */
export function pathWaits(input: { messages: number; messagesUnknown: boolean }): boolean {
  return input.messagesUnknown && input.messages < QUIET_LINE;
}

/** Pure: show "We couldn't read your messages" (Instagram, access off, not decided yet). */
export function messagesOffShown(p: {
  platform: string;
  dmAccessMissing: boolean;
  commentsOnly?: boolean;
  messagesRereading?: boolean;
  commentsFound: number;
  messagesFound: number;
}): boolean {
  return (
    !p.messagesRereading &&
    messagesUnknown(p) &&
    pathWaits({ messages: p.commentsFound + p.messagesFound, messagesUnknown: true })
  );
}

// --- When the results show ---------------------------------------------------------------------

/**
 * "reading": the read is still going (the questions and live numbers show). "holding": the read
 * is done but the Google search is still on its way: the reading screen stays as it is (no new
 * words) for at most LISTING_WAIT_MS. "ready": the read is done but a question is open, so the
 * reading screen stays and says "Your results are ready". "results": move on to the results.
 */
export type ResultsGate = "reading" | "holding" | "ready" | "results";

/**
 * Pure: onboarding PA (owner, 11 Dec): the questions belong to the reading screen, and the screen
 * never swaps while one is open. The read never waits for the questions; once it's done, an open
 * question ("Is this you?", the website question) holds the results until it's answered or put
 * off with Not now. Nothing open: the results at once.
 *
 * The reading screen waits for the Google search (owner, 11 Dec): `listing` is the server's hold
 * (listing-hold.ts, from the read's ready_at and the listing), the same for the page's render and
 * the poll, so a reload picks the same screen. "asking" holds until the owner answers or puts it
 * off in this visit (after a reload, it shows again); "pending" holds without a question.
 */
export function resultsGate(input: {
  readDone: boolean;
  /** A question is showing on the reading screen right now. */
  questionOpen: boolean;
  /** The server's hold for the Google search; "go" when not given. */
  listing?: ListingHold;
  /** "Is this you?" was answered or put off (Not now) on this visit. */
  questionPutOff?: boolean;
}): ResultsGate {
  if (!input.readDone) return "reading";
  if (input.questionOpen) return "ready";
  if (input.listing === "asking" && !input.questionPutOff) return "ready";
  if (input.listing === "pending") return "holding";
  return "results";
}

// --- "Your page is quiet": the words -----------------------------------------------------------

export interface QuietCopy {
  title: string;
  line: string;
  helpTitle: string;
  /** "Tailored for getting people talking", with Change (shown when the tag was guessed). */
  tailored: string;
}

/**
 * Pure: the board's "The words change with what the owner wants" table for step 1. Replies on the
 * quiet path: "posts that ask something bring messages, and Waggle answers them" (Which path).
 */
export function quietCopy(input: {
  path: Exclude<ReadPath, "busy">;
  tag: ReadTag;
  brandName: string | null;
}): QuietCopy {
  const fresh = input.path === "new";
  const name = input.brandName?.trim() || "your business";
  const line: Record<ReadTag, string> = {
    engagement: fresh
      ? "Get people talking. Posts that ask something get comments, and comments get you seen."
      : "Get people talking again. Posts that ask something get comments, and comments get you seen.",
    brand: `Get ${name} known. Post every week so more people nearby see your name.`,
    replies: "Posts that ask something bring messages, and Waggle answers them.",
  };
  return {
    title: fresh ? "Let’s start your page" : "Your page is quiet",
    line: line[input.tag],
    helpTitle:
      input.tag === "brand"
        ? "Waggle can help you get known"
        : "Waggle can help you get people talking",
    tailored: TAILORED[input.tag],
  };
}

export const TAILORED: Record<ReadTag, string> = {
  engagement: "Tailored for getting people talking",
  brand: "Tailored for getting known",
  replies: "Tailored for never missing a message",
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "You posted 2 times in 30 days." (null when the posts aren't known). */
export function postedLine(postsFound: number | null): string | null {
  if (postsFound === null) return null;
  if (postsFound === 0) return "You didn’t post in the last 30 days.";
  return `You posted ${plural(postsFound, "time", "times")} in 30 days.`;
}

/**
 * Under the strip, as stats (owner's feedback, 4 Dec): "2 posts you made", "3 comments, messages",
 * "1 waiting". The posts stand out in honey when they were counted, else what's waiting.
 */
export function quietStats(input: {
  postsFound: number | null;
  messages: number;
  waiting: number;
}): {
  stats: { key: string; value: string; label: string }[];
  accent: string;
} {
  const stats = [
    ...(input.postsFound === null
      ? []
      : [
          {
            key: "posts",
            value: String(input.postsFound),
            label: input.postsFound === 1 ? "post you made" : "posts you made",
          },
        ]),
    {
      key: "messages",
      value: String(input.messages),
      label: input.messages === 1 ? "comment or message" : "comments, messages",
    },
    { key: "waiting", value: String(input.waiting), label: "waiting" },
  ];
  return { stats, accent: input.postsFound === null ? "waiting" : "posts" };
}

/** How a platform can be connected for posting today (not "setup" steps still to build). */
const POSTING_CONNECTS: readonly string[] = ["oauth", "password", "code"];

/**
 * "Waggle can help you get people talking" (owner's feedback, 4 Dec): every platform Waggle posts
 * to today, in the platform list's order (Instagram and Facebook first).
 */
export const POSTING_PLATFORMS: readonly string[] = PLATFORM_IDS.filter(
  (id) =>
    PLATFORMS[id].post !== null &&
    PLATFORMS[id].kind !== "soon" &&
    POSTING_CONNECTS.includes(PLATFORMS[id].connect),
);

/** Pure: the marks a row shows, at most `max`, and how many more ("+N"; 0 for none). */
export function marksRow(
  platforms: readonly string[],
  max: number,
): { shown: string[]; more: number } {
  const shown = platforms.slice(0, Math.max(0, max));
  return { shown, more: platforms.length - shown.length };
}
