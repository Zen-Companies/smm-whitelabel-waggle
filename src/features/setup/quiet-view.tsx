import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "cn";
import { BackToChoice } from "./back-to-choice";
import { PlatformMark } from "@/components/app/platform-mark";
import {
  findings,
  LANE3_SECOND,
  LANE3_THIRD,
  startWithLabel,
  type WaitingFinding,
} from "./engagement-path";
import { OnboardingSteps } from "./onboarding-steps";
import { marksRow, POSTING_PLATFORMS, quietCopy, type ReadTag } from "./quiet-path";
import { PRIMARY } from "./setup-frame";

// Combined onboarding, part 3 (approved 5 Dec, board RCombinedFlow2): Walter's Q1 "What Waggle
// found", the relayout of "Your page is quiet" (4 Dec). The step bar, "<Platform> · @handle · last
// 30 days", the 30-day strip (their posts against comments and messages), the findings that are
// true (few posts, one place only, what's waiting with the oldest's words: the owner's own
// customer, shown here, never logged), What we recommend 1–3 with the platforms row and "Start
// with the N waiting →" (B1), then ← Back, Skip (Q1a) and Write my first post. A page with
// nothing at all (or a read that failed) keeps "Let's start your page", without the strip.
// Worker Bee's questions are gone (decision 4): no Change. Computer and phone, one layout.

export interface QuietScreen {
  path: "quiet" | "new";
  /** A busy page whose owner picked "Get more engagement" (never called quiet). */
  busy?: boolean;
  tag: ReadTag;
  /** Kept for the results email's words; the screen no longer offers Change (decision 4). */
  guessed: boolean;
  brandName: string | null;
  /** The platform read ("facebook") and its name. */
  platformId: string;
  platform: string;
  /** "@sunnysidebakes", or null. */
  handle: string | null;
  /** Every platform connected (one: "Only on <Platform>"). */
  connected: string[];
  postsFound: number | null;
  /** The page's own posts per day, 30 days, today last. */
  postDays: number[];
  /** Comments and messages per day, the same days. */
  messageDays: number[];
  /** Comments and DMs found in the 30 days. */
  messages: number;
  /** What can still be answered now (the answer queue); null: nothing. */
  waitingNow: WaitingFinding | null;
}

/** Where "Start with the N waiting" goes: B1, part 2's answer screen in its 1-message variant. */
export const ENGAGEMENT_ANSWER_HREF = "/setup/answer?from=engagement";

/** Every platform Waggle posts to; the row wraps on a phone, "+N" past this many. */
const MARKS = marksRow(POSTING_PLATFORMS, 6);

export function QuietView({
  screen,
  skip,
  fromChoice = false,
}: {
  screen: QuietScreen;
  skip: ReactNode;
  /** Opened from the choice after the scan: ← Back returns to it (else to Connect). */
  fromChoice?: boolean;
}) {
  const fresh = screen.path === "new";
  const copy = quietCopy({ path: screen.path, tag: screen.tag, brandName: screen.brandName });
  const list = findings({
    postsFound: screen.postsFound,
    connected: screen.connected,
    waiting: screen.waitingNow,
  });
  const w = screen.waitingNow;
  return (
    <div className="mx-auto flex w-full max-w-[608px] flex-1 flex-col gap-4">
      <OnboardingSteps current={2} second={LANE3_SECOND} third={LANE3_THIRD} />
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[24px] leading-tight font-semibold md:text-[28px]">
          {/* M5 (owner, 11 Dec): its own title; the choice keeps "Here's what Waggle found". */}
          {fresh ? copy.title : "Your page needs more posts"}
        </h1>
        {fresh ? (
          <p className="text-ink-2 text-[14px]">{copy.line}</p>
        ) : (
          <p className="text-ink-2 inline-flex flex-wrap items-center gap-1.5 text-[13.5px]">
            <PlatformMark platform={screen.platformId} size={16} />
            {screen.platform}
            {screen.handle ? ` · ${screen.handle}` : ""} · last 30 days
          </p>
        )}
      </div>

      {!fresh && <PostsStrip posts={screen.postDays} messages={screen.messageDays} />}

      {list.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0" aria-label="What Waggle found">
          {list.map((f) => (
            <li key={f.key} className="flex items-start gap-2.5 text-[14px] leading-snug">
              <b
                aria-hidden
                className={cn(
                  "w-3 shrink-0 text-center font-extrabold",
                  f.tone === "red" ? "text-danger" : "text-honey-text",
                )}
              >
                !
              </b>
              <span>
                <b className="font-semibold">{f.title}</b>{" "}
                <span className="text-ink-2">{f.line}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      <section className="border-honey-border bg-honey-tint flex flex-col gap-2.5 rounded-[18px] border p-4">
        <h2 className="font-display text-[17px] font-semibold">What we recommend</h2>
        <p className="m-0 text-[14px]">
          <b className="font-semibold">1 · Post more to get more engagement</b>{" "}
          <span className="text-ink-2">Aim for once a week.</span>
        </p>
        <p className="m-0 text-[14px]">
          <b className="font-semibold">2 · Share it everywhere</b>{" "}
          <span className="text-ink-2">
            Write it once. Waggle posts it to every account you add.
          </span>
        </p>
        <span className="flex flex-wrap items-center gap-1.5" aria-hidden>
          {MARKS.shown.map((m) => (
            <span key={m} className={cn(!screen.connected.includes(m) && "opacity-40")}>
              <PlatformMark platform={m} size={22} />
            </span>
          ))}
          {MARKS.more > 0 && (
            <span className="text-ink-3 text-xs font-semibold">+{MARKS.more}</span>
          )}
        </span>
        <p className="m-0 text-[14px]">
          <b className="font-semibold">3 · Ready when the replies come in</b>{" "}
          <span className="text-ink-2">One inbox with a reply ready.</span>{" "}
          {w && (
            <Link
              href={ENGAGEMENT_ANSWER_HREF}
              className="text-ink -my-3 inline-block py-3 font-semibold underline"
            >
              {startWithLabel(w.count)}
            </Link>
          )}
        </p>
      </section>

      <div className="border-line bg-page sticky bottom-0 z-10 -mx-4 mt-auto flex flex-wrap items-center gap-3 border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        {fromChoice ? (
          <BackToChoice className="text-ink-2 hover:text-ink mr-auto inline-flex min-h-11 cursor-pointer items-center px-1 text-sm font-medium" />
        ) : (
          <Link
            href="/connect"
            className="text-ink-2 hover:text-ink mr-auto inline-flex min-h-11 items-center px-1 text-sm font-medium no-underline"
          >
            ← Back
          </Link>
        )}
        {skip}
        <Link href="/setup/first-post" className={`${PRIMARY} no-underline`}>
          Write my first post
        </Link>
      </div>
    </div>
  );
}

/** The 30-day strip: a row for the owner's posts and one for comments and messages. */
function PostsStrip({ posts, messages }: { posts: number[]; messages: number[] }) {
  return (
    <section className="card flex flex-col gap-2 p-4" aria-label="Your last 30 days">
      <StripRow label="Your posts" days={posts} tone="bg-ink" />
      <StripRow label="Comments and messages" days={messages} tone="bg-honey" />
      <p className="text-ink-3 m-0 flex flex-wrap gap-x-3 text-[12.5px]">
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="bg-ink inline-block size-2.5 rounded-[2px]" /> Your posts
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="bg-honey inline-block size-2.5 rounded-[2px]" /> Comments and
          messages
        </span>
      </p>
    </section>
  );
}

function StripRow({ label, days, tone }: { label: string; days: number[]; tone: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="grid flex-1 grid-cols-[repeat(30,minmax(0,1fr))] gap-[2px]" aria-hidden>
        {days.map((n, i) => (
          <span
            key={i}
            className={`h-3 rounded-[3px] ${n > 0 ? tone : "bg-subtle"}`}
            title={n > 0 ? String(n) : undefined}
          />
        ))}
      </span>
      <span className="sr-only">
        {label}: {days.reduce((a, b) => a + b, 0)} in the last 30 days
      </span>
    </div>
  );
}
