"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "cn";
import { FlowFooter, ProblemBox } from "./first-post-parts";
import {
  scheduleNextPostsNow,
  startFreeMonthCheckout,
  startFreeMonthForPosts,
  writeNextPostsAction,
} from "./next-posts-actions";
import type { NextPostsScreen, SavedPostView } from "./next-posts-data";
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
      <FreeOffer posts={posts} hours={hours} error={error} />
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
 * The no-card owner's step 5. M12 (owner, 11 Dec): one purpose, the posts; no free-month offer here.
 * A plain Next (the posts kept, wanted on a schedule) opens the plan screen after it (S35), which
 * sells the plan; Not now goes to What's waiting. On a phone: the posts one line each ("See the
 * posts" opens them).
 */
function FreeOffer({
  posts,
  hours,
  error,
}: {
  posts: SavedPostView[];
  hours: { long: string; short: string };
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
      {error && <ProblemBox>{error}</ProblemBox>}
      <FlowFooter
        back={
          <Link href={NOT_NOW_HREF} className={`${QUIET} no-underline`}>
            Not now
          </Link>
        }
      >
        <FreeMonthButton label="Next" />
      </FlowFooter>
    </Shell>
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
