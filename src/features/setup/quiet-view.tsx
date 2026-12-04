"use client";

import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { Check } from "lucide-react";
import { PlatformMark } from "@/components/app/platform-mark";
import { saveReadAnswerAction } from "./read-answer-actions";
import {
  marksRow,
  POSTING_PLATFORMS,
  postedLine,
  quietCopy,
  quietStats,
  READ_QUESTIONS,
  type ReadTag,
} from "./quiet-path";
import { PRIMARY, StatRow } from "./setup-frame";

// Quiet accounts, step 1 (board "1 · Your page is quiet", approved 4 Dec): replaces "What you
// missed" when the read found fewer than 5 messages (behind QUIET_PATH_ENABLED). The title and
// first line follow what the owner wants (the board's words table); a guessed tag says so, with
// Change. The 30-day strip shows their posts against messages; "new" pages (nothing at all, or a
// read that failed) get "Let's start your page" and no strip. Computer and phone, one layout.

export interface QuietScreen {
  path: "quiet" | "new";
  /**
   * Combined onboarding (5 Dec): a busy page whose owner picked "Get more engagement". Never
   * called quiet: the title is "What Waggle found" (part 3 relayouts this screen).
   */
  busy?: boolean;
  tag: ReadTag;
  /** The tag is Waggle's guess (skipped or never answered): "Tailored for … · Change". */
  guessed: boolean;
  brandName: string | null;
  postsFound: number | null;
  /** The page's own posts per day, 30 days, today last. */
  postDays: number[];
  /** Comments and messages per day, the same days. */
  messageDays: number[];
  /** Comments and DMs found in the 30 days. */
  messages: number;
  waiting: number;
}

const WHY = [
  { n: 1, title: "You post", sub: "Some followers see it first" },
  { n: 2, title: "They react", sub: "Likes and comments show it to more" },
  { n: 3, title: "You go quiet", sub: "You show up less, fewer messages" },
] as const;

// The same four on a computer and a phone (owner's feedback, 4 Dec).
const HELPS = [
  "Writes posts for you from one line",
  "Best hours to post, from your followers",
  "Never go quiet: next posts ready each week",
  "One post, everywhere you’re connected",
] as const;

/** Every platform Waggle posts to; the row wraps on a phone, "+N" past this many. */
const MARKS = marksRow(POSTING_PLATFORMS, 12);

export function QuietView({ screen, skip }: { screen: QuietScreen; skip: ReactNode }) {
  const [tag, setTag] = useState<ReadTag>(screen.tag);
  const [guessed, setGuessed] = useState(screen.guessed);
  const [changing, setChanging] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  const copy = quietCopy({ path: screen.path, tag, brandName: screen.brandName });
  const posted = postedLine(screen.postsFound);
  const want = READ_QUESTIONS[0];

  const pick = (value: ReadTag) =>
    start(async () => {
      setFailed(false);
      const r = await saveReadAnswerAction({ question: "want", value });
      if (!r.ok) {
        setFailed(true);
        return;
      }
      setTag(value);
      setGuessed(false);
      setChanging(false);
    });

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
          {screen.busy ? "What Waggle found" : copy.title}
        </h1>
        <p className="text-ink-2 text-[14px]">{copy.line}</p>
        {guessed && !changing && (
          <p className="text-ink-3 text-[13px]">
            {copy.tailored} ·{" "}
            <button
              type="button"
              className="link-inline cursor-pointer"
              onClick={() => setChanging(true)}
            >
              Change
            </button>
          </p>
        )}
        {changing && (
          <div className="flex flex-col gap-2 pt-1" role="group" aria-label={want.title}>
            <p className="text-[13.5px] font-semibold">{want.title}</p>
            <div className="flex flex-wrap gap-2">
              {want.options.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  disabled={pending}
                  aria-pressed={o.value === tag}
                  className="border-line-strong bg-surface hover:border-ink aria-pressed:border-ink inline-flex min-h-10 items-center rounded-full border px-3.5 py-1.5 text-sm font-semibold disabled:opacity-60"
                  onClick={() => pick(o.value as ReadTag)}
                >
                  {o.label}
                </button>
              ))}
            </div>
            {failed && (
              <p role="alert" className="text-danger text-[13px]">
                That didn’t save. Tap it again.
              </p>
            )}
          </div>
        )}
      </div>

      {screen.path === "quiet" && (
        <PostsStrip
          posts={screen.postDays}
          messages={screen.messageDays}
          stats={quietStats({
            postsFound: screen.postsFound,
            messages: screen.messages,
            waiting: screen.waiting,
          })}
        />
      )}

      <section className="card flex flex-col gap-3 p-4">
        <h2 className="text-[15px] font-semibold">
          Why it’s quiet
          <span className="hidden sm:inline">: how Facebook and Instagram pick who sees you</span>
          <span className="text-ink-3 block text-[13px] font-normal sm:hidden">
            How Facebook and Instagram pick who sees you
          </span>
        </h2>
        <ol className="grid gap-2.5 sm:grid-cols-3">
          {WHY.map((w) => (
            <li key={w.n} className="flex items-start gap-2.5">
              <span className="bg-honey-tint text-honey-text inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[12px] font-bold">
                {w.n}
              </span>
              <span className="flex flex-col text-[13.5px] leading-snug">
                <b className="font-semibold">{w.title}</b>
                <span className="text-ink-2">{w.sub}</span>
              </span>
            </li>
          ))}
        </ol>
        <p className="text-ink-2 text-[13.5px]">
          {posted && <b className="text-ink font-semibold">{posted} </b>}
          Post every week, at the hours your followers are online
          <span className="hidden sm:inline">, to stay in their feed</span>.
        </p>
      </section>

      <section className="border-honey-border bg-honey-tint flex flex-col gap-3 rounded-[18px] border p-4">
        <h2 className="text-[15px] font-semibold">{copy.helpTitle}</h2>
        <span className="flex flex-wrap items-center gap-1.5" aria-hidden>
          {MARKS.shown.map((m) => (
            <PlatformMark key={m} platform={m} size={24} />
          ))}
          {MARKS.more > 0 && (
            <span className="text-ink-3 text-xs font-semibold">+{MARKS.more}</span>
          )}
        </span>
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {HELPS.map((h) => (
            <li key={h} className="flex items-start gap-2 text-[13.5px]">
              <Check className="text-honey-text mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{h}</span>
            </li>
          ))}
        </ul>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <Link
          href="/connect"
          className="text-ink-2 hover:text-ink mr-auto hidden min-h-11 items-center px-1 text-sm font-medium sm:inline-flex"
        >
          ← Back
        </Link>
        {skip}
        <Link href="/setup/first-post" className={`${PRIMARY} no-underline`}>
          Write my first post
        </Link>
      </div>
    </div>
  );
}

/** "Your last 30 days": a row for the owner's posts and one for messages, a dot per day. */
function PostsStrip({
  posts,
  messages,
  stats,
}: {
  posts: number[];
  messages: number[];
  stats: ReturnType<typeof quietStats>;
}) {
  return (
    <section className="card flex flex-col gap-2.5 p-4" aria-label="Your last 30 days">
      <h2 className="text-[15px] font-semibold">Your last 30 days</h2>
      <StripRow label="Your posts" phoneLabel="Posts" days={posts} tone="bg-honey" />
      <StripRow label="Messages" phoneLabel="Messages" days={messages} tone="bg-[#3B6FB6]" />
      <StatRow stats={stats.stats} accent={stats.accent} label="Your last 30 days, in numbers" />
    </section>
  );
}

function StripRow({
  label,
  phoneLabel,
  days,
  tone,
}: {
  label: string;
  phoneLabel: string;
  days: number[];
  tone: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-ink-2 w-[72px] shrink-0 text-[12.5px]">
        <span className="hidden sm:inline">{label}</span>
        <span className="sm:hidden">{phoneLabel}</span>
      </span>
      <span className="grid flex-1 grid-cols-[repeat(30,minmax(0,1fr))] gap-[2px]" aria-hidden>
        {days.map((n, i) => (
          <span
            key={i}
            className={`h-3 rounded-[3px] ${n > 0 ? tone : "bg-subtle"}`}
            title={n > 0 ? String(n) : undefined}
          />
        ))}
      </span>
      <span className="sr-only">{days.reduce((a, b) => a + b, 0)} in the last 30 days</span>
    </div>
  );
}
