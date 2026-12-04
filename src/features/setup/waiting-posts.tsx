import Link from "next/link";
import { Check } from "lucide-react";
import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import { loadReturnFacts } from "./answer-queue";
import { loadWaitingPosts, type WaitingPostsScreen } from "./next-posts-data";
import { FreeMonthButton, PostRow } from "./next-posts-flow";
import { PRIMARY } from "./setup-frame";
import { WaitingRows } from "./waiting-rows";

// Quiet accounts, part 3: 6b "What's waiting", Option A (board approved 4 Dec, recommended): for
// owners without a card, What's waiting leads with their posts: the first post live, then the 3
// saved posts, each with Post now (free once each, to the one platform they connected), then the
// free month for posting on their own, on every account. Today's waiting messages below.

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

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

/** /setup/waiting ("Done for now", "Not now"): the posts first, then today's waiting messages. */
export async function WaitingPostsView() {
  const tenant = await getCurrentTenant();
  const db = getServiceClient();
  const now = new Date();
  const [screen, facts] = await Promise.all([
    loadWaitingPosts(db, tenant),
    loadReturnFacts(db, tenant.id, new Date(now.getTime() - WEEK_MS), now),
  ]);
  const waiting = facts.groups.reduce((n, g) => n + g.dms + g.comments, 0);
  const answers = can(tenant.role, "replies.approve");
  return (
    <main className="mx-auto flex w-full max-w-[640px] flex-col gap-4 px-4 pt-6 pb-16 md:pt-8">
      <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
        What’s waiting
      </h1>
      <WaitingPostsBlock screen={screen} />
      {waiting > 0 ? (
        <section className="flex flex-col gap-2" aria-label="Messages waiting">
          <WaitingRows groups={facts.groups} />
          {answers && (
            <Link href="/catch-up/reply?again=1" className={cn(PRIMARY, "self-start no-underline")}>
              Answer
            </Link>
          )}
        </section>
      ) : (
        <p className="text-ink-2 m-0 flex items-center gap-2 text-sm">
          {facts.groups[0] && <PlatformMark platform={facts.groups[0].platform} size={18} />}
          No messages waiting right now.
        </p>
      )}
    </main>
  );
}
