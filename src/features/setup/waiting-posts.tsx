import Link from "next/link";
import { Check } from "lucide-react";
import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import type { WaitingPostsScreen } from "./next-posts-data";
import { FreeMonthButton, PostRow } from "./next-posts-flow";
import { PRIMARY, QUIET } from "./setup-frame";
import { postTitleNow } from "./engagement-path";
import { loadEngagementHome, MessageRow, OnlyPostingCard } from "./free-home";

// Quiet accounts, part 3: 6b "What's waiting", Option A (board approved 4 Dec, recommended): for
// owners without a card, What's waiting leads with their posts: the first post live, then the 3
// saved posts, each with Post now (free once each, to the one platform they connected), then the
// free month for posting on their own, on every account. Today's waiting messages below.

/** The posts part, on /setup/waiting and on top of today's What's waiting. Null: nothing to show. */
export function WaitingPostsBlock({ screen }: { screen: WaitingPostsScreen }) {
  const { first, posts, platformName, noCard, needsMedia } = screen;
  if (!first && !posts.length) return null;
  const open = posts.filter((p) => p.mayPost);
  return (
    <div className="flex flex-col gap-3">
      {first && (
        <p className="border-success/30 bg-success-soft text-success m-0 flex flex-wrap items-center gap-x-2 rounded-2xl border px-4 py-3 text-sm">
          <Check className="size-4 shrink-0" strokeWidth={3} aria-hidden />
          <span>
            <b className="font-semibold">Your first post is live on {platformName}.</b>
            <span className="hidden sm:inline"> Nice start.</span>
          </span>
          {first.url && (
            <a
              href={first.url}
              target="_blank"
              rel="noreferrer"
              className="text-ink ml-auto hidden font-semibold underline sm:inline"
            >
              See it ↗
            </a>
          )}
        </p>
      )}
      {posts.length > 0 && (
        <section className="flex flex-col gap-2" aria-label="Your saved posts">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-[15px] font-semibold">Your {posts.length} posts are saved</h2>
            {open.length > 0 && (
              <p className="text-ink-2 m-0 text-[13.5px]">
                {needsMedia
                  ? needsMedia.short
                  : noCard
                    ? `Post them one at a time to ${platformName}. Free, no card.`
                    : "Post them one at a time, or schedule them."}
              </p>
            )}
          </div>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {posts.map((p) => (
              <PostRow
                key={p.id}
                post={p}
                end={
                  p.mayPost ? (
                    <Link
                      href={`/setup/first-post?saved=${p.id}`}
                      className={cn(PRIMARY, "min-h-9 shrink-0 px-3 no-underline")}
                    >
                      {needsMedia?.button ?? "Post now"}
                    </Link>
                  ) : (
                    <span className="text-success inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold">
                      <Check className="size-4" aria-hidden />
                      {p.status === "scheduled" || p.status === "queued" ? "Scheduled" : "Posted"}
                    </span>
                  )
                }
              />
            ))}
          </ul>
          {noCard && open.length > 0 && (
            <div className="border-honey-border bg-honey-tint flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[18px] border p-4 text-[14px]">
              <p className="m-0 min-w-[200px] flex-1">
                Want them to go out on their own, on every account?{" "}
                <span className="text-ink-2">
                  <b className="text-ink font-semibold">$0 today.</b>
                </span>
              </p>
              <FreeMonthButton label="Start your free month" />
            </div>
          )}
          {!noCard && !needsMedia && open.length > 0 && (
            <Link href="/setup/next-posts" className="text-ink-2 self-start text-sm underline">
              Schedule them
            </Link>
          )}
        </section>
      )}
    </div>
  );
}

/**
 * /setup/waiting ("Done for now", "Not now"): Walter's Q7A (combined onboarding, part 3, approved
 * 5 Dec). What's waiting on <Platform>: the green "Your first post is live" band, "Your 3 posts are
 * saved" with Post now on each (free, by hand, to the 1 account), the message row (B1), the Solo
 * card for owners without a card, and a bar with Go to my home and Post "<next>" now.
 */
export async function WaitingPostsView() {
  const tenant = await getCurrentTenant();
  const db = getServiceClient();
  const home = await loadEngagementHome(db, tenant);
  const { posts: screen } = home;
  const open = screen.posts.filter((p) => p.mayPost);
  const next = open[0] ?? null;
  const answers = can(tenant.role, "replies.approve");
  return (
    <main className="mx-auto flex min-h-[calc(100dvh-64px)] w-full max-w-[640px] flex-col gap-4 px-4 pt-6 md:pt-8">
      <div className="flex flex-col gap-1">
        {screen.noCard && (
          <span className="border-line bg-surface text-ink-2 self-start rounded-full border px-2.5 py-0.5 text-[12px] font-bold">
            Free
          </span>
        )}
        <h1 className="font-display text-[24px] leading-tight font-semibold md:text-[28px]">
          What’s waiting
        </h1>
        <p className="text-ink-2 m-0 text-[13.5px]">
          On your {home.platformName} · checked just now
        </p>
      </div>
      {screen.first && (
        <p className="border-success/30 bg-success-soft text-success m-0 flex flex-wrap items-center gap-x-2 rounded-2xl border px-4 py-3 text-sm">
          <Check className="size-4 shrink-0" strokeWidth={3} aria-hidden />
          <span>
            <b className="font-semibold">Your first post is live</b> on {screen.platformName}. Nice
            start.
          </span>
          {screen.first.url && (
            <a
              href={screen.first.url}
              target="_blank"
              rel="noreferrer"
              className="text-ink ml-auto font-semibold underline"
            >
              See it ↗
            </a>
          )}
        </p>
      )}
      {screen.posts.length > 0 && (
        <section
          className="border-honey bg-surface flex flex-col gap-2.5 rounded-[18px] border-[1.5px] p-4"
          aria-label="Your saved posts"
        >
          <div className="flex flex-col gap-0.5">
            <h2 className="font-display text-[17px] font-semibold">
              Your {screen.posts.length} posts are saved
            </h2>
            {open.length > 0 && (
              <p className="text-ink-2 m-0 text-[13.5px]">
                {screen.needsMedia
                  ? screen.needsMedia.short
                  : screen.noCard
                    ? `Post them one at a time to ${screen.platformName}. Free, no card.`
                    : "Post them one at a time, or schedule them."}
              </p>
            )}
          </div>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {screen.posts.map((p) => (
              <PostRow
                key={p.id}
                post={p}
                end={
                  p.mayPost ? (
                    <Link
                      href={`/setup/first-post?saved=${p.id}`}
                      className={cn(PRIMARY, "min-h-9 shrink-0 gap-1.5 px-3 no-underline")}
                    >
                      <PlatformMark platform={home.platformId} size={16} />
                      {screen.needsMedia?.button ?? "Post now"}
                    </Link>
                  ) : (
                    <span className="text-success inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold">
                      <Check className="size-4" aria-hidden />
                      {p.status === "scheduled" || p.status === "queued" ? "Scheduled" : "Posted"}
                    </span>
                  )
                }
              />
            ))}
          </ul>
          {!screen.noCard && !screen.needsMedia && open.length > 0 && (
            <Link href="/setup/next-posts" className="text-ink-2 self-start text-sm underline">
              Schedule them
            </Link>
          )}
        </section>
      )}
      {answers && home.waiting ? (
        <MessageRow w={home.waiting} />
      ) : (
        <p className="text-ink-2 m-0 flex items-center gap-2 text-sm">
          <PlatformMark platform={home.platformId} size={18} />
          No messages waiting right now.
        </p>
      )}
      {screen.noCard && (
        <OnlyPostingCard platformId={home.platformId} platformName={home.platformName} />
      )}
      <div className="border-line bg-page sticky bottom-0 z-10 -mx-4 mt-auto flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        <Link
          href={screen.noCard ? "/catch-up" : "/today"}
          className={cn(QUIET, "no-underline")}
        >
          Go to my home
        </Link>
        {next && !screen.needsMedia && (
          <Link
            href={`/setup/first-post?saved=${next.id}`}
            className={cn(PRIMARY, "gap-2 no-underline")}
          >
            <PlatformMark platform={home.platformId} size={18} />
            {postTitleNow(next.title)}
          </Link>
        )}
      </div>
    </main>
  );
}
