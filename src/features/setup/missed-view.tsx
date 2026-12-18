import Link from "next/link";
import { cookies } from "next/headers";
import { cn } from "cn";
import { ConfirmEmailLine } from "@/features/tenants";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { getServiceClient } from "@/lib/supabase/service";
import { AnswerFlow, ChatLoading } from "./answer-flow";
import { loadAnswerQueue, namesLine } from "./answer-queue";
import { loadMissedAnswer, loadMissedReturn, loadMorePlaces } from "./missed-data";
import { MarkMissedSeen } from "./missed-seen";
import { AddPlatformButton, MoreAccounts } from "./more-accounts";
import { LAST_VISIT_COOKIE } from "./missed-visit";
import { PRIMARY, QUIET } from "./setup-frame";
import { WaggleHandles } from "./waggle-handles";
import { WaitingRows } from "./waiting-rows";
import { BeeDivider } from "./bee-divider";
import { TrustBadge } from "./trust-badge";
import { WaitingPostsBlock } from "./waiting-posts";

// Free is back (board "The whole Free flow", approved 1 Dec, section G): a Free Owner opens on
// "What's waiting" each visit, with live numbers from the Inbox and what Waggle answered since
// the last visit, and the + chips pitch (more accounts = Solo or Team). /missed/answer answers
// them one at a time.

function Shell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <main
      className={cn(
        "mx-auto flex w-full flex-col gap-4 px-4 py-6 md:py-10",
        wide ? "max-w-[1080px] md:px-8" : "max-w-[560px]",
      )}
    >
      {children}
    </main>
  );
}

/**
 * /catch-up: coming back (board "The Free flow, screen by screen", 12, approved 2 Dec). Three looks
 * by time away: "While you were away" (what came in, what was lost in red, what closes soon),
 * the same sitting (under 2 hours: what they answered, what's left), or all caught up. Free has
 * no dashboard, so there's no way into the app from here; adding a platform is the way on.
 */
export async function MissedReturnView() {
  const [jar, zone] = await Promise.all([cookies(), viewerTimeZone()]);
  const { look, since, now, facts, posts, onFree, firstName, platform, more } =
    await loadMissedReturn(Number(jar.get(LAST_VISIT_COOKIE)?.value));
  const waiting = facts.closeToday + facts.commentsOpen;
  const sinceWords = sinceLine(since, now, zone);
  const answerLabel =
    look === "same_day"
      ? `Keep going · ${waiting} left`
      : facts.newDrafted > 0
        ? `Review the ${facts.newDrafted === 1 ? "reply" : `${facts.newDrafted} replies`}`
        : `Answer ${waiting === 1 ? "this one" : `these ${waiting}`} now`;
  return (
    <Shell wide>
      <MarkMissedSeen waiting={waiting} visit="return" />
      {/* Free has no dashboard, where this line used to live (approved 2 Dec). */}
      <ConfirmEmailLine />
      {/* Desktop: what's waiting with the buttons under it on the left, the pitch and what
          Waggle does on the right, the bee's trail between. A phone reads it top to bottom and
          ends on the buttons, so everything is seen before them. */}
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:gap-x-8 md:gap-y-4">
        <div className="flex min-w-0 flex-col gap-3 md:col-start-1 md:row-start-1">
          {posts && <WaitingPostsBlock screen={posts} />}
          <div className="flex flex-col gap-1">
            <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
              {look === "away"
                ? "While you were away"
                : look === "same_day"
                  ? `Welcome back, ${firstName}`
                  : "All caught up"}
            </h1>
            <p className="text-ink-2 text-[14px]">
              {look === "away"
                ? `Since ${sinceWords} · on your ${platform}`
                : look === "same_day"
                  ? `On your ${platform} · checked just now`
                  : `Nothing new on ${platform} since ${sinceWords}`}
            </p>
          </div>

          {look === "caught_up" ? (
            <>
              <p className="border-success/30 bg-success-soft text-success rounded-2xl border px-4 py-3 text-sm font-medium">
                ✓ Every message has an answer or was skipped.
              </p>
              {more.length > 0 && (
                <p className="text-ink-2 text-sm">
                  Your other platforms might not be this quiet. Waggle can check them too.
                </p>
              )}
            </>
          ) : (
            <>
              {look === "away" && facts.newSince > 0 && (
                <Row tone="green">
                  <b className="font-semibold">
                    {facts.newSince} new message{facts.newSince === 1 ? "" : "s"}.
                  </b>{" "}
                  {facts.newDrafted === facts.newSince
                    ? `Waggle wrote replies to ${facts.newSince === 1 ? "it" : `all ${facts.newSince}`}, ready for your OK.`
                    : facts.newDrafted > 0
                      ? `Waggle wrote replies to ${facts.newDrafted}, ready for your OK.`
                      : "Waggle is writing the replies."}
                </Row>
              )}
              {facts.answeredCount > 0 && (
                <Row tone="green">
                  <b className="font-semibold">You answered {facts.answeredCount}</b> ·{" "}
                  {namesLine(
                    [...new Set(facts.answered.map((a) => a.author.split(" ")[0]!))],
                    facts.answeredCount,
                  )}
                </Row>
              )}
              {facts.lockedSince > 0 && (
                <Row tone="red">
                  <b className="font-semibold">Lost while you were away: {facts.lockedSince}</b>
                  <br />
                  {namesLine(facts.lostNames, facts.lockedSince)} · their 24 hours ran out
                </Row>
              )}
              {/* Each platform's waiting rows stand out (approved 2 Dec). */}
              <WaitingRows groups={facts.groups} />
            </>
          )}
        </div>
        <div className="md:col-start-2 md:row-span-2 md:row-start-1 md:flex">
          <BeeDivider />
        </div>
        <div className="flex min-w-0 flex-col gap-5 md:col-start-3 md:row-span-2 md:row-start-1 md:pt-1">
          {more.length > 0 && <MoreAccounts platform={platform} more={more} />}
          <WaggleHandles />
        </div>
        <div className="flex flex-col gap-3 self-start md:col-start-1 md:row-start-2">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {waiting > 0 && (
              <Link href="/catch-up/reply?again=1" className={cn(PRIMARY, "no-underline")}>
                {answerLabel}
              </Link>
            )}
            {more.length > 0 && (
              <AddPlatformButton more={more} skip={waiting > 0} primary={waiting === 0} />
            )}
            {!onFree && (
              <Link href="/today" className={cn(QUIET, "justify-center no-underline")}>
                Go to dashboard
              </Link>
            )}
          </div>
          <TrustBadge />
        </div>
      </div>
    </Shell>
  );
}

/** Pure: "Sunday 4 pm" (within a week), else "Nov 24". */
export function sinceLine(since: Date, now: Date, timeZone = "UTC"): string {
  const days = (now.getTime() - since.getTime()) / 86_400_000;
  const opts: Intl.DateTimeFormatOptions =
    days < 6
      ? { weekday: "long", hour: "numeric", timeZone }
      : { month: "short", day: "numeric", timeZone };
  return new Intl.DateTimeFormat("en-US", opts)
    .format(since)
    .replace(" AM", " am")
    .replace(" PM", " pm");
}

function Row({
  tone,
  children,
}: {
  tone: "green" | "red" | "honey" | "white";
  children: React.ReactNode;
}) {
  const look = {
    green: "border-success/30 bg-success-soft text-success",
    red: "border-danger-border bg-danger-soft text-danger",
    honey: "border-honey-border bg-honey-tint text-ink",
    white: "border-line bg-surface text-ink",
  }[tone];
  return <p className={cn("rounded-2xl border px-4 py-3 text-sm", look)}>{children}</p>;
}

/** /catch-up/reply: the chat with Waggle, live from the Inbox (approved 2 Dec). */
export async function MissedAnswerView({
  fresh = false,
  platform: only = null,
}: {
  fresh?: boolean;
  /** Only this platform's messages (a platform just connected after the card, 2 Dec). */
  platform?: string | null;
} = {}) {
  const screen = await loadMissedAnswer(only);
  if (!screen) {
    return (
      <Shell>
        <p>An owner or admin answers these.</p>
      </Shell>
    );
  }
  const jar = await cookies();
  const { now, ...chat } = screen;
  const skipped = decodeURIComponent(jar.get("waggle_skipped")?.value ?? "")
    .split(",")
    .filter((id) => /^[0-9a-f-]{36}$/.test(id));
  return (
    <Shell wide>
      <AnswerFlow
        // A new render (a refresh after Next kept the page alive) starts the chat over.
        key={now.getTime()}
        skippedIds={skipped}
        fresh={fresh}
        {...chat}
        knowSeen={!!jar.get("waggle_know_seen")}
      />
    </Shell>
  );
}

/** The chat's loading state, in the page's frame (the route's loading screen). */
export function MissedAnswerLoading() {
  return (
    <Shell wide>
      <ChatLoading />
    </Shell>
  );
}

/**
 * What "What you missed" has waiting, for the checkout page (3 Dec): how many messages, on the
 * platform connected first. Null before anything is connected.
 */
export async function waitingSummary(
  tenantId: string,
): Promise<{ count: number; platform: string } | null> {
  const db = getServiceClient();
  const [queue, places] = await Promise.all([
    loadAnswerQueue(db, tenantId, new Date()),
    loadMorePlaces(db, tenantId),
  ]);
  if (!places.connected) return null;
  return { count: queue.length, platform: places.connected };
}
