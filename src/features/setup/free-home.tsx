import Link from "next/link";
import { Check } from "lucide-react";
import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
import { loadPlans, orgOnFree } from "@/features/billing";
import { loadCatchUpProgress } from "@/features/catch-up";
import { platformLabel } from "@/lib/social/platforms";
import type { ServiceClient } from "@/lib/supabase/service";
import { loadAnswerQueue } from "./answer-queue";
import {
  agoWords,
  freeMonthHero,
  postedLast30,
  postedSavedLine,
  waitingCount,
  waitingFinding,
  type WaitingFinding,
} from "./engagement-path";
import { loadConnected, loadLivePost, type LivePost } from "./first-post-data";
import { loadWaitingPosts, type WaitingPostsScreen } from "./next-posts-data";
import { FreeMonthButton } from "./next-posts-flow";
import { ENGAGEMENT_ANSWER_HREF } from "./quiet-view";
import { PRIMARY } from "./setup-frame";

// Combined onboarding, part 3 (approved 5 Dec, board RCombinedFlow2): the Free home on lane 3
// ("Get more engagement"). Free owners land on /catch-up; with their pick "engagement" it shows
// Walter's Q1a "Pick up where you left off" before the first post, and Q7b "Welcome back,
// <Business>" after it (decision 2: the free month leads). The message row opens B1; "Try it free
// for a month" opens the card (Q8), "Start my free month" the plan page (Q6). Decision 6: Free
// keeps posting by hand to its 1 account ("Or keep posting for free. Nothing changes." is true).
// The bottom tab bar and the app shell are part 4.

export interface EngagementHome {
  brandName: string | null;
  platformId: string;
  platformName: string;
  connected: string[];
  postsFound: number | null;
  waiting: WaitingFinding | null;
  first: LivePost | null;
  posts: WaitingPostsScreen;
  soloUsd: number;
}

export async function loadEngagementHome(
  db: ServiceClient,
  tenant: { id: string; organizationId: string; name: string | null },
): Promise<EngagementHome> {
  const now = new Date();
  const [accounts, queue, progress, posts, plans, { data: t }] = await Promise.all([
    loadConnected(db, tenant.id),
    loadAnswerQueue(db, tenant.id, now).catch(() => []),
    loadCatchUpProgress(db, tenant.id, now).catch(() => null),
    loadWaitingPosts(db, tenant),
    loadPlans(db),
    db.from("tenants").select("first_post_id").eq("id", tenant.id).single(),
  ]);
  const sorted = [...accounts].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const platformId = sorted[0]?.platform ?? "facebook";
  const first = t?.first_post_id ? await loadLivePost(db, tenant.id, t.first_post_id) : null;
  return {
    brandName: tenant.name?.trim() || null,
    platformId,
    platformName: platformLabel(platformId),
    connected: [...new Set(accounts.map((a) => a.platform))],
    postsFound: progress?.postsFound ?? null,
    waiting: waitingFinding(
      queue.map((q) => ({ receivedAt: q.receivedAt, text: q.text, hasDraft: !!q.draft })),
      now,
    ),
    first: first && first.status !== "failed" && first.status !== "cancelled" ? first : null,
    posts,
    soloUsd: plans.solo.monthlyUsd,
  };
}

/** Free with the engagement pick: Q1a before the first post, Q7b after it. */
export async function shouldShowEngagementHome(
  db: ServiceClient,
  input: { tenantId: string; organizationId: string; isOwner: boolean },
): Promise<boolean> {
  if (!input.isOwner) return false;
  const [onFree, { data }] = await Promise.all([
    orgOnFree(db, input.organizationId),
    db.from("tenants").select("start_path").eq("id", input.tenantId).single(),
  ]);
  return onFree && data?.start_path === "engagement";
}

export function FreeHomeView({ home }: { home: EngagementHome }) {
  const started = !!home.first || home.posts.posts.some((p) => !p.mayPost);
  return (
    <main className="mx-auto flex w-full max-w-[560px] flex-col gap-4 px-4 py-6 md:py-10">
      {started ? <WelcomeBack home={home} /> : <PickUp home={home} />}
    </main>
  );
}

/** "Free" chip, Walter's (decision 1). */
function FreeChip() {
  return (
    <span className="border-line bg-surface text-ink-2 self-start rounded-full border px-2.5 py-0.5 text-[12px] font-bold">
      Free
    </span>
  );
}

/** Walter's Q1a: skipped the first post, nothing lost. */
function PickUp({ home }: { home: EngagementHome }) {
  const posted = postedLast30(home.postsFound);
  return (
    <>
      <FreeChip />
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[24px] leading-tight font-semibold md:text-[28px]">
          Pick up where you left off
        </h1>
        <p className="text-ink-2 text-[14px]">You&apos;re on Free · 1 account · nothing was lost</p>
      </div>
      <section className="border-honey bg-surface flex flex-col gap-2.5 rounded-[18px] border-[1.5px] p-4">
        <h2 className="font-display text-[17px] font-semibold">✎ Your first post</h2>
        <p className="text-ink-2 m-0 text-[14px]">
          {posted && <b className="text-danger font-semibold">{posted} </b>}
          Write one now and Waggle does the wording. About 2 minutes.
        </p>
        <Link href="/setup/first-post" className={cn(PRIMARY, "w-full no-underline")}>
          Write my first post
        </Link>
        <Link href="/setup" className="text-ink-2 self-center text-[13px] underline">
          See what Waggle found
        </Link>
      </section>
      {home.waiting && <MessageRow w={home.waiting} />}
      {home.connected.length <= 1 && (
        <OnlyPostingCard platformId={home.platformId} platformName={home.platformName} />
      )}
    </>
  );
}

/** Walter's Q7b: the Free home after the first post, the free month on top (decision 2). */
function WelcomeBack({ home }: { home: EngagementHome }) {
  const open = home.posts.posts.filter((p) => p.mayPost);
  const next = open[0] ?? null;
  const postedCount = (home.first ? 1 : 0) + home.posts.posts.filter((p) => !p.mayPost).length;
  return (
    <>
      <FreeChip />
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[24px] leading-tight font-semibold md:text-[28px]">
          Welcome back{home.brandName ? `, ${home.brandName}` : ""}
        </h1>
        <p className="text-ink-2 text-[14px]">You&apos;re on Free · 1 account · {home.platformName}</p>
      </div>
      <section className="border-honey bg-honey-tint flex flex-col gap-2.5 rounded-[18px] border-[1.5px] p-4">
        <span className="font-display text-honey-text text-[12px] font-bold tracking-[0.1em] uppercase">
          Your free month is waiting
        </span>
        <h2 className="font-display text-[18px] leading-tight font-semibold">
          {freeMonthHero(open.length)}
        </h2>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[14px]">
          {[
            "Posts go out on their own, at your best hours",
            "One post to every account (up to 3)",
            "Auto-reply for the easy ones",
          ].map((l) => (
            <li key={l} className="flex items-start gap-2">
              <Check className="text-success mt-0.5 size-4 shrink-0" strokeWidth={2.6} aria-hidden />
              {l}
            </li>
          ))}
        </ul>
        <p className="m-0 text-[13.5px]">
          <b className="font-semibold">$0 today</b> · then ${home.soloUsd} a month · cancel any time
        </p>
        <FreeMonthButton className="w-full" />
      </section>
      <section className="card flex flex-col gap-2 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold">Your next post</h2>
          {home.posts.posts.length > 0 && (
            <span className="text-success text-[12.5px] font-semibold">
              {postedSavedLine(postedCount, open.length)}
            </span>
          )}
        </div>
        {next ? (
          <div className="flex items-center gap-3">
            <span className="bg-honey-tint text-honey-text shrink-0 rounded-md px-1.5 py-1 text-[11px] font-extrabold tracking-wide uppercase">
              {next.weekday} {next.date}
            </span>
            <b className="min-w-0 flex-1 truncate text-[14px] font-semibold">{next.title}</b>
            <Link
              href={`/setup/first-post?saved=${next.id}`}
              className={cn(PRIMARY, "min-h-9 shrink-0 gap-1.5 px-3 no-underline")}
            >
              <PlatformMark platform={home.platformId} size={16} />
              Post it<span className="sr-only"> to {home.platformName}</span>
            </Link>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-ink-2 min-w-0 flex-1 text-[13.5px]">
              Write it in a line. Waggle does the wording.
            </span>
            <Link
              href="/setup/first-post?new=1"
              className={cn(PRIMARY, "min-h-9 shrink-0 gap-1.5 px-3 no-underline")}
            >
              <PlatformMark platform={home.platformId} size={16} />
              Write a post
            </Link>
          </div>
        )}
      </section>
      {home.waiting && <MessageRow w={home.waiting} />}
      <p className="text-ink-3 m-0 text-center text-[12.5px]">
        On Free you keep posting to your 1 account, by hand. Nothing changes.
      </p>
    </>
  );
}

/** "💬 1 message waiting · “Do you do birthday cakes?” · 3 days ago · Answer" (opens B1). */
export function MessageRow({ w }: { w: WaitingFinding }) {
  return (
    <Link
      href={ENGAGEMENT_ANSWER_HREF}
      className="border-line bg-surface hover:border-honey text-ink flex items-center gap-3 rounded-2xl border px-3.5 py-3 no-underline"
    >
      <span aria-hidden className="text-[18px]">
        💬
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="text-[14px] font-semibold">{waitingCount(w.count)}</b>
        <span className="text-ink-2 truncate text-[12.5px]">
          {w.quote ? `“${w.quote}” · ` : ""}
          {agoWords(w.days)}
        </span>
      </span>
      <span className="text-honey-text shrink-0 text-[13px] font-semibold underline">Answer</span>
    </Link>
  );
}

/** Walter's Solo card on Q1a and Q7A: "You're only posting on <Platform>". */
export function OnlyPostingCard({
  platformId,
  platformName,
}: {
  platformId: string;
  platformName: string;
}) {
  const others = ["instagram", "tiktok", "googlebusiness", "linkedin", "facebook"]
    .filter((p) => p !== platformId)
    .slice(0, 4);
  return (
    <section className="card flex flex-col gap-2 p-4">
      <span className="flex items-center gap-1.5" aria-hidden>
        <PlatformMark platform={platformId} size={22} />
        {others.map((p) => (
          <span key={p} className="opacity-40">
            <PlatformMark platform={p} size={22} />
          </span>
        ))}
      </span>
      <h2 className="text-[15px] font-semibold">You&apos;re only posting on {platformName}</h2>
      <p className="text-ink-2 m-0 text-[13.5px]">
        Share the same post to {others.slice(0, 3).map(platformLabel).join(", ")} and more. Waggle
        posts it everywhere at once.
      </p>
      <FreeMonthButton checkout label="Try it free for a month" className="w-full" />
      <p className="text-ink-3 m-0 text-center text-[12.5px]">
        Solo plan · $0 today · we remind you before it ends
        <br />
        Or keep posting for free. Nothing changes.
      </p>
    </section>
  );
}
