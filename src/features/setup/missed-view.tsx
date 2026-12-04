import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cn } from "cn";
import { can } from "@/features/orgs";
import { orgOnFree } from "@/features/billing";
import { loadPlatformStatuses, statusOf } from "@/features/platforms";
import { ConfirmEmailLine, getCurrentTenant } from "@/features/tenants";
import { CONNECTABLE, platformLabel } from "@/lib/social/platforms";
import { getCurrentUser } from "@/lib/supabase/server";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { UNDO_WINDOW_MS } from "@/features/approvals";
import { AnswerFlow, ChatLoading } from "./answer-flow";
import { loadWhatIKnow } from "./what-i-know";
import { loadAnswerQueue, loadReturnFacts, namesLine, returnLook } from "./answer-queue";
import { firstNameOf } from "./copy";
import { MarkMissedSeen } from "./missed-seen";
import { AddPlatformButton, MoreAccounts, type MoreChip } from "./more-accounts";
import { LAST_VISIT_COOKIE } from "./missed-visit";
import { PRIMARY, QUIET } from "./setup-frame";
import { WaggleHandles } from "./waggle-handles";
import { WaitingRows } from "./waiting-rows";
import { BeeDivider } from "./bee-divider";
import { TrustBadge } from "./trust-badge";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { loadWaitingPosts } from "./next-posts-data";
import { WaitingPostsBlock } from "./waiting-posts";
import { FreeHomeView, loadEngagementHome, shouldShowEngagementHome } from "./free-home";

// Free is back (board "The whole Free flow", approved 1 Dec, section G): a Free Owner opens on
// "What's waiting" each visit, with live numbers from the Inbox and what Waggle answered since
// the last visit, and the + chips pitch (more accounts = Solo or Team). /missed/answer answers
// them one at a time.

const MORE_FIRST = ["tiktok", "facebook", "instagram", "googlebusiness"] as const;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** The places not connected yet, in the pitch's order. */
export async function loadMorePlaces(
  db: ServiceClient,
  tenantId: string,
): Promise<{ connected: string | null; using: number; more: MoreChip[] }> {
  const [{ data: accounts }, statuses] = await Promise.all([
    db
      .from("social_accounts")
      .select("platform, created_at")
      .eq("tenant_id", tenantId)
      .order("created_at"),
    loadPlatformStatuses(db),
  ]);
  const have = new Set((accounts ?? []).map((a) => a.platform));
  const places = [
    ...MORE_FIRST,
    ...CONNECTABLE.filter((p) => !(MORE_FIRST as readonly string[]).includes(p)),
  ];
  return {
    connected: accounts?.[0]?.platform ?? null,
    using: have.size,
    more: places
      .filter((p) => !have.has(p) && statusOf(statuses, p) === "available")
      .map((p) => ({ platform: p, label: platformLabel(p) })),
  };
}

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
  const tenant = await getCurrentTenant();
  const db = getServiceClient();
  const now = new Date();
  const [user, onFree, jar, zone] = await Promise.all([
    getCurrentUser(),
    orgOnFree(db, tenant.organizationId),
    cookies(),
    viewerTimeZone(),
  ]);
  const isOwner = can(tenant.role, "billing.view");
  const lastRaw = Number(jar.get(LAST_VISIT_COOKIE)?.value);
  const since =
    Number.isFinite(lastRaw) && lastRaw > 0 && lastRaw < now.getTime()
      ? new Date(lastRaw)
      : new Date(now.getTime() - WEEK_MS);
  const [facts, places, posts] = await Promise.all([
    loadReturnFacts(db, tenant.id, since, now),
    loadMorePlaces(db, tenant.id),
    // Quiet accounts (6b, Option A, 4 Dec): no-card owners with saved posts see them first.
    quietPathEnabled() && onFree ? loadWaitingPosts(db, tenant) : Promise.resolve(null),
  ]);
  // Nothing connected yet: Connect first.
  if (!places.connected) redirect("/connect");
  // Combined onboarding, part 3 (approved 5 Dec): Free with the engagement pick gets Walter's Free
  // home: Q1a before the first post, Q7b after it.
  if (
    quietPathEnabled() &&
    (await shouldShowEngagementHome(db, {
      tenantId: tenant.id,
      organizationId: tenant.organizationId,
      isOwner,
    }))
  ) {
    return <FreeHomeView home={await loadEngagementHome(db, tenant)} />;
  }
  const platform = platformLabel(places.connected);
  const waiting = facts.closeToday + facts.commentsOpen;
  const look = returnLook(facts, since, now);
  const name = firstNameOf(user.user_metadata?.full_name, user.email);
  const sinceWords = sinceLine(since, now, zone);
  const more = isOwner && onFree ? places.more : [];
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
                  ? `Welcome back, ${name}`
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
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, "replies.approve")) {
    return (
      <Shell>
        <p>An owner or admin answers these.</p>
      </Shell>
    );
  }
  const db = getServiceClient();
  const now = new Date();
  const [queue, places, onFree, know, jar, sentBefore] = await Promise.all([
    loadAnswerQueue(db, tenant.id, now, only),
    loadMorePlaces(db, tenant.id),
    orgOnFree(db, tenant.organizationId),
    loadWhatIKnow(db, tenant.id),
    cookies(),
    // Every reply this business ever sent (the Done checklist's "N replies sent", QA 2 Dec).
    db
      .from("drafts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .eq("status", "sent")
      .then((r) => r.count ?? 0),
  ]);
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
        queue={queue}
        platform={only ?? places.connected ?? "instagram"}
        platformName={
          only
            ? platformLabel(only)
            : places.connected
              ? platformLabel(places.connected)
              : "your account"
        }
        more={onFree && can(tenant.role, "billing.view") ? places.more : []}
        undoMs={UNDO_WINDOW_MS}
        business={know.business}
        facts={know.facts}
        knowSeen={!!jar.get("waggle_know_seen")}
        sentBefore={sentBefore}
        onFree={onFree && can(tenant.role, "billing.view")}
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
