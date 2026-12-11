"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
import { platformLabel } from "@/lib/social/platforms";
import { FlowFooter, ProblemBox } from "./first-post-parts";
import {
  scheduleNextPostsNow,
  startFreeMonthCheckout,
  startFreeMonthForPosts,
  writeNextPostsAction,
} from "./next-posts-actions";
import type { NextPostsScreen, SavedPostView } from "./next-posts-data";
import { offerHeadline } from "./next-posts-offer";
import { ExitLink } from "./exit-link";
import { PRIMARY, QUIET } from "./setup-frame";
import { Lane3Top } from "./onboarding-steps";

// Quiet accounts, part 3 (board "Quiet accounts: the whole flow", approved 4 Dec), at
// /setup/next-posts: 5 "Your next 3 posts are ready". Worker Bee writes 3 posts (once; they're
// saved), each on a day at the account's best hours or good hours; then the free month offer:
// "Not now" → What's waiting (6b), "Start my free month" → the plan page (6a). On a paid plan:
// "Schedule these". Feedback in place, never a toast. The offer (board "Your next 3 posts: the
// free-month offer", Option A, chosen 4 Dec): one card that says when the posts go out, where,
// what Worker Bee does after, the price and its button; on a phone the posts fold to one line
// each and the button sticks to the bottom.

const TITLE = "Your next 3 posts are ready";

/** The date tile: "Tue / 8 / Dec". */
function DateTile({ post }: { post: SavedPostView }) {
  return (
    <span className="border-line bg-surface flex w-12 shrink-0 flex-col items-center rounded-xl border py-1.5 leading-tight">
      <span className="text-ink-3 text-[12px] font-semibold uppercase">{post.weekday}</span>
      <span className="font-display text-[20px] font-semibold">{post.date}</span>
      <span className="text-ink-3 text-[12px]">{post.month}</span>
    </span>
  );
}

export function PostRow({
  post,
  end,
  full = false,
}: {
  post: SavedPostView;
  end?: ReactNode;
  /** The whole text also on a phone (the posts opened with "See the posts"). */
  full?: boolean;
}) {
  return (
    <li className="card flex items-start gap-3 p-3">
      <DateTile post={post} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <b className="text-[14px] font-semibold">{post.title}</b>
        <span
          className={cn("text-ink-2 text-[13.5px]", !full && "line-clamp-1 sm:line-clamp-none")}
        >
          “{post.text}”
        </span>
      </div>
      {end ?? (
        <span className="text-ink-3 hidden shrink-0 text-[13px] font-medium sm:block">
          {post.clock}
        </span>
      )}
    </li>
  );
}

export function NextPostsFlow({ screen }: { screen: NextPostsScreen }) {
  const [posts, setPosts] = useState(screen.posts);
  const [hours, setHours] = useState(screen.hours);
  const [whenLine, setWhenLine] = useState(screen.offer.schedule);
  const [error, setError] = useState<string | null>(null);
  const [writing, startWrite] = useTransition();
  const [scheduling, startSchedule] = useTransition();
  const asked = useRef(false);

  const write = () =>
    startWrite(async () => {
      setError(null);
      const r = await writeNextPostsAction();
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setPosts(r.posts);
      setHours(r.hours);
      setWhenLine(r.schedule);
    });

  // Written once, on the first visit (one AI call); saved after that.
  useEffect(() => {
    if (asked.current || screen.posts.length || !screen.connected) return;
    asked.current = true;
    write();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on the first visit
  }, []);

  const schedule = () =>
    startSchedule(async () => {
      setError(null);
      const r = await scheduleNextPostsNow();
      if (r?.error) setError(r.error);
    });

  if (!screen.connected) {
    return (
      <Shell>
        <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
          {TITLE.replace(" are ready", "")}
        </h1>
        <p className="text-ink-2 text-[14px]">
          Connect an account first, and Worker Bee plans your next posts.
        </p>
        <div>
          <Link href="/connect" className={`${PRIMARY} no-underline`}>
            Connect
          </Link>
        </div>
      </Shell>
    );
  }

  if (!posts.length) {
    return (
      <Shell>
        <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
          {TITLE}
        </h1>
        {error ? (
          <ProblemBox>
            <span className="min-w-[200px] flex-1">{error}</span>
            <button type="button" className={PRIMARY} disabled={writing} onClick={write}>
              Try again
            </button>
          </ProblemBox>
        ) : (
          <>
            <p className="card flex items-center gap-2 p-4 text-[14px]" role="status">
              <span aria-hidden>🐝</span> Worker Bee is writing your next 3 posts…
            </p>
            <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-hidden>
              {[0, 1, 2].map((i) => (
                <li key={i} className="skeleton h-[72px] rounded-2xl" />
              ))}
            </ul>
          </>
        )}
        <FlowFooter
          back={
            <Link href="/setup/waiting" className={`${QUIET} no-underline`}>
              Not now
            </Link>
          }
        >
          {null}
        </FlowFooter>
      </Shell>
    );
  }

  const open = posts.filter((p) => !p.taken);
  // Onboarding fix 2 (board "Fix 2", TikTok-only): each post needs a video, which Worker Bee
  // can't make, so they aren't scheduled on their own: add one to each, then post.
  if (screen.needsMedia) {
    return (
      <NeedsMedia posts={posts} words={screen.needsMedia} noCard={screen.noCard} error={error} />
    );
  }
  if (!screen.paid) {
    return (
      <FreeOffer
        posts={posts}
        count={open.length || posts.length}
        hours={hours}
        schedule={whenLine}
        offer={screen.offer}
        error={error}
      />
    );
  }
  return (
    <Shell>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
          {TITLE}
        </h1>
        <p className="text-ink-2 text-[14px]">
          <span className="hidden sm:inline">{hours.long}</span>
          <span className="sm:hidden">{hours.short}</span>
        </p>
      </div>
      <PostList posts={posts} />
      {open.length > 0 && (
        <p className="border-honey-border bg-honey-tint m-0 rounded-[18px] border p-4 text-[14px]">
          <b className="font-semibold">Schedule these</b> and they go out on their own, on{" "}
          {screen.scheduleOn || "Facebook"}.
        </p>
      )}
      {error && <ProblemBox>{error}</ProblemBox>}
      <FlowFooter
        back={
          // A real way out (onboarding P5, 11 Dec), not a plain link the gate sent back.
          <ExitLink how="go_home" to="/today" className={`${QUIET} no-underline`}>
            Not now
          </ExitLink>
        }
      >
        {open.length > 0 && (
          <button type="button" className={PRIMARY} disabled={scheduling} onClick={schedule}>
            {scheduling ? "Scheduling…" : "Schedule these"}
          </button>
        )}
      </FlowFooter>
    </Shell>
  );
}

function PostList({ posts, full = false }: { posts: SavedPostView[]; full?: boolean }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {posts.map((p) => (
        <PostRow
          key={p.id}
          post={p}
          full={full}
          end={
            p.taken ? (
              <span className="text-success inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold">
                <Check className="size-4" aria-hidden />
                {p.status === "scheduled" || p.status === "queued" ? "Scheduled" : "Posted"}
              </span>
            ) : undefined
          }
        />
      ))}
    </ul>
  );
}

const NOT_NOW_HREF = "/setup/waiting";

/** TikTok-only (onboarding fix 2): the posts with "Add video" each; Later; the free month. */
function NeedsMedia({
  posts,
  words,
  noCard,
  error,
}: {
  posts: SavedPostView[];
  words: NonNullable<NextPostsScreen["needsMedia"]>;
  noCard: boolean;
  error: string | null;
}) {
  return (
    <Shell>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
          {TITLE}
        </h1>
        <p className="text-ink-2 text-[14px]">
          <span className="hidden sm:inline">{words.long}</span>
          <span className="sm:hidden">{words.short}</span>
        </p>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {posts.map((p) => (
          <PostRow
            key={p.id}
            post={p}
            end={
              p.taken ? (
                <span className="text-success inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold">
                  <Check className="size-4" aria-hidden />
                  Posted
                </span>
              ) : (
                <Link
                  href={`/setup/first-post?saved=${p.id}`}
                  className={cn(PRIMARY, "shrink-0 px-3 no-underline")}
                >
                  {words.button}
                </Link>
              )
            }
          />
        ))}
      </ul>
      {error && <ProblemBox>{error}</ProblemBox>}
      <FlowFooter
        back={
          <Link href={NOT_NOW_HREF} className={`${QUIET} no-underline`}>
            Later
          </Link>
        }
      >
        {noCard ? <FreeMonthButton /> : null}
      </FlowFooter>
    </Shell>
  );
}

/**
 * The no-card owner's step 5 (Option A): the posts, then the offer card with the button inside it
 * and "Not now" as a quiet link under it. On a phone: the posts one line each ("See the posts"
 * opens them), the card compact, and the button in a bar stuck to the bottom.
 */
function FreeOffer({
  posts,
  count,
  hours,
  schedule,
  offer,
  error,
}: {
  posts: SavedPostView[];
  count: number;
  hours: { long: string; short: string };
  schedule: string;
  offer: NextPostsScreen["offer"];
  error: string | null;
}) {
  const [unfolded, setUnfolded] = useState(false);
  return (
    <Shell>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
          {TITLE}
        </h1>
        <p className="text-ink-2 text-[14px]">
          <span className="hidden sm:inline">{hours.long}</span>
          <span className="sm:hidden">{hours.short}</span>
        </p>
      </div>

      <div className={cn(unfolded ? "block" : "hidden", "sm:block")}>
        <PostList posts={posts} full={unfolded} />
      </div>
      {!unfolded && (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0 sm:hidden">
          {posts.map((p) => (
            <li
              key={p.id}
              className="border-line bg-surface flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2 text-[14px]"
            >
              <span className="bg-honey-tint text-honey-text shrink-0 rounded-md px-1.5 py-1 text-[12px] font-extrabold tracking-wide uppercase">
                {p.weekday} {p.date}
              </span>
              <b className="min-w-0 truncate font-semibold">{p.title}</b>
              {p.taken && (
                <Check className="text-success ml-auto size-4 shrink-0" aria-label="Out" />
              )}
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        aria-expanded={unfolded}
        className="text-ink-2 hover:text-ink -mt-2 inline-flex min-h-11 items-center gap-1 self-start text-[13.5px] font-semibold sm:hidden"
        onClick={() => setUnfolded((u) => !u)}
      >
        {unfolded ? "Fold the posts" : "See the posts"}
        <ChevronDown className={cn("size-4", unfolded && "rotate-180")} aria-hidden />
      </button>

      <section
        aria-labelledby="free-month-offer"
        className="border-honey bg-surface flex flex-col gap-3 rounded-[18px] border-[1.5px] p-4 shadow-[0_6px_18px_rgba(201,138,0,0.14)] sm:p-5"
      >
        <h2
          id="free-month-offer"
          className="font-display m-0 text-[18px] leading-tight font-semibold sm:text-[21px]"
        >
          {offerHeadline(count)}
        </h2>
        {schedule && <p className="m-0 text-[14.5px] font-semibold">{schedule}</p>}
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="Where they go out">
          {offer.platforms.map((p) =>
            p.connected ? (
              <li
                key={p.platform}
                className="border-line bg-surface inline-flex min-h-11 items-center gap-1.5 rounded-full border py-1 pr-3 pl-1 text-[13.5px] font-medium"
              >
                <PlatformMark platform={p.platform} size={22} />
                {platformLabel(p.platform)}
                <span className="text-success font-bold">
                  ✓<span className="hidden sm:inline"> connected</span>
                </span>
              </li>
            ) : (
              <li key={p.platform}>
                <Link
                  href={p.href ?? "/connect-more"}
                  className="border-line-strong text-ink-2 hover:text-ink hover:border-ink inline-flex min-h-11 items-center gap-1.5 rounded-full border border-dashed py-1 pr-3 pl-1 text-[13.5px] font-medium no-underline"
                >
                  <PlatformMark platform={p.platform} size={22} />
                  <span className="hidden sm:inline">{platformLabel(p.platform)} · </span>+ Add
                  <span className="sr-only sm:hidden"> {platformLabel(p.platform)}</span>
                </Link>
              </li>
            ),
          )}
        </ul>
        {/* Honest (owner, 4 Dec): these 3 are words only, so they go to Facebook; a platform added
            now gets the posts made next, not these. */}
        {offer.platforms.some((p) => !p.connected) && (
          <p className="text-ink-3 m-0 -mt-1 text-[12.5px]">+ Add: for your next posts</p>
        )}
        <ul className="m-0 hidden list-none flex-col gap-2 p-0 text-[14px] sm:flex">
          <OfferCheck>Scheduled at your best hours</OfferCheck>
          <OfferCheck>One post to every account, from Posts</OfferCheck>
          <OfferCheck note="nothing is sent without your OK">
            Worker Bee drafts the answers to what comes back
          </OfferCheck>
        </ul>
        <ul className="m-0 flex list-none flex-wrap gap-x-3 gap-y-1 p-0 text-[13px] font-semibold sm:hidden">
          {["Best hours", "Every account, from Posts", "Answers drafted"].map((w) => (
            <li key={w} className="inline-flex items-center gap-1">
              <Tick small />
              {w}
            </li>
          ))}
        </ul>
        <div className="border-line text-ink-2 flex flex-col gap-0.5 border-t pt-3 text-[13.5px]">
          <span className="hidden sm:inline">
            <b className="text-ink text-[15px] font-semibold">$0 today</b>
          </span>
          <span className="hidden sm:inline">
            Then ${offer.soloUsd}/month from {offer.chargeOn} · We email you 3 days before · Cancel
            any time
          </span>
          <span className="sm:hidden">
            <b className="text-ink font-semibold">$0 today</b> · then ${offer.soloUsd}/mo from{" "}
            {offer.chargeOn}
          </span>
        </div>
        <div className="hidden sm:block">
          <FreeMonthButton className="w-full" />
        </div>
      </section>
      <Link
        href={NOT_NOW_HREF}
        className="text-ink-2 hover:text-ink hidden min-h-11 items-center self-center text-[13.5px] font-medium underline sm:inline-flex"
      >
        Not now · post them yourself, one at a time
      </Link>
      {error && <ProblemBox>{error}</ProblemBox>}

      <div className="border-line bg-surface sticky bottom-0 z-10 -mx-4 mt-auto flex flex-col gap-1 border-t px-4 pt-3 pb-[max(10px,env(safe-area-inset-bottom))] shadow-[0_-6px_14px_rgba(23,20,15,0.07)] sm:hidden">
        <FreeMonthButton className="w-full" />
        <Link
          href={NOT_NOW_HREF}
          className="text-ink-2 hover:text-ink inline-flex min-h-11 items-center self-center text-[13.5px] font-medium underline"
        >
          Not now
        </Link>
        <span className="text-ink-3 text-center text-[12px]">
          We email you 3 days before · Cancel any time
        </span>
      </div>
    </Shell>
  );
}

function Tick({ small = false }: { small?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "bg-success text-surface inline-flex shrink-0 items-center justify-center rounded-full",
        small ? "size-4" : "mt-0.5 size-[18px]",
      )}
    >
      <Check className={small ? "size-2.5" : "size-3"} strokeWidth={3.5} />
    </span>
  );
}

function OfferCheck({ children, note }: { children: ReactNode; note?: string }) {
  return (
    <li className="flex items-start gap-2">
      <Tick />
      <span>
        <b className="font-semibold">{children}</b>
        {note && <span className="text-ink-3"> · {note}</span>}
      </span>
    </li>
  );
}

/** "Start my free month" (also on What's waiting): marks the posts wanted, opens the plan page. */
export function FreeMonthButton({
  label = "Start my free month",
  className,
  checkout = false,
}: {
  label?: string;
  className?: string;
  /** Part 3: straight to the card (Q8) instead of the plan page (Try it free for a month). */
  checkout?: boolean;
}) {
  return (
    <form action={checkout ? startFreeMonthCheckout : startFreeMonthForPosts}>
      <SubmitButton label={label} className={className} />
    </form>
  );
}

function SubmitButton({ label, className }: { label: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={cn(PRIMARY, className)} disabled={pending}>
      {pending ? "Opening…" : label}
    </button>
  );
}

/** Walter's chrome on lane 3 (part 3, Q5): the step bar and the dots, 4 of 4. */
function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-4 pt-6 pb-4 sm:pb-16 md:pt-8">
      <Lane3Top />
      {children}
    </main>
  );
}
