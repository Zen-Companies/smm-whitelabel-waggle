"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Check } from "lucide-react";
import { cn } from "cn";
import { FlowFooter, ProblemBox } from "./first-post-parts";
import {
  scheduleNextPostsNow,
  startFreeMonthForPosts,
  writeNextPostsAction,
} from "./next-posts-actions";
import type { NextPostsScreen, SavedPostView } from "./next-posts-data";
import { PRIMARY, QUIET } from "./setup-frame";

// Quiet accounts, part 3 (board "Quiet accounts: the whole flow", approved 4 Dec), at
// /setup/next-posts: 5 "Your next 3 posts are ready". Worker Bee writes 3 posts (once; they're
// saved), each on a day at the account's best hours or good hours; then the free month offer:
// "Not now" → What's waiting (6b), "Start my free month" → the plan page (6a). On a paid plan:
// "Schedule these". Feedback in place, never a toast.

const TITLE = "Your next 3 posts are ready";

/** The date tile: "Tue / 8 / Dec". */
function DateTile({ post }: { post: SavedPostView }) {
  return (
    <span className="border-line bg-surface flex w-12 shrink-0 flex-col items-center rounded-xl border py-1.5 leading-tight">
      <span className="text-ink-3 text-[11px] font-semibold uppercase">{post.weekday}</span>
      <span className="font-display text-[20px] font-semibold">{post.date}</span>
      <span className="text-ink-3 text-[11px]">{post.month}</span>
    </span>
  );
}

export function PostRow({ post, end }: { post: SavedPostView; end?: ReactNode }) {
  return (
    <li className="card flex items-start gap-3 p-3">
      <DateTile post={post} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <b className="text-[14px] font-semibold">{post.title}</b>
        <span className="text-ink-2 line-clamp-1 text-[13.5px] sm:line-clamp-none">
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
          Connect your Facebook or Instagram page first, and Worker Bee plans your next posts.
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
            <button
              type="button"
              className={cn(PRIMARY, "min-h-9")}
              disabled={writing}
              onClick={write}
            >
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
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {posts.map((p) => (
          <PostRow
            key={p.id}
            post={p}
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
      {screen.paid ? (
        open.length > 0 && (
          <p className="border-honey-border bg-honey-tint m-0 rounded-[18px] border p-4 text-[14px]">
            <b className="font-semibold">Schedule these</b> and they go out on their own, on your
            Facebook page.
          </p>
        )
      ) : (
        <section className="border-honey-border bg-honey-tint flex flex-col gap-1 rounded-[18px] border p-4 text-[14px]">
          <p className="m-0">
            <b className="font-semibold">Schedule these and post everywhere</b>
            <span className="hidden sm:inline"> · both come with your free month.</span>
            <span className="sm:hidden">. Both come with your free month.</span>
          </p>
          <p className="text-ink-2 m-0 text-[13.5px]">
            <b className="text-ink font-semibold">$0 today.</b> {screen.priceLine}
          </p>
        </section>
      )}
      {error && <ProblemBox>{error}</ProblemBox>}
      <FlowFooter
        back={
          screen.paid ? (
            <Link href="/today" className={`${QUIET} no-underline`}>
              Not now
            </Link>
          ) : (
            <Link href="/setup/waiting" className={`${QUIET} no-underline`}>
              Not now
            </Link>
          )
        }
      >
        {screen.paid ? (
          open.length > 0 && (
            <button type="button" className={PRIMARY} disabled={scheduling} onClick={schedule}>
              {scheduling ? "Scheduling…" : "Schedule these"}
            </button>
          )
        ) : (
          <FreeMonthButton />
        )}
      </FlowFooter>
    </Shell>
  );
}

/** "Start my free month" (also on What's waiting): marks the posts wanted, opens the plan page. */
export function FreeMonthButton({ label = "Start my free month" }: { label?: string }) {
  return (
    <form action={startFreeMonthForPosts}>
      <SubmitButton label={label} />
    </form>
  );
}

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={PRIMARY} disabled={pending}>
      {pending ? "Opening…" : label}
    </button>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-4 pt-6 pb-4 sm:pb-16 md:pt-8">
      {children}
    </main>
  );
}
