import Link from "next/link";
import { BeeBody } from "@/components/app/bee";
import { PlatformMark } from "@/components/app/platform-mark";
import { cn } from "cn";
import { loadCatchUpProgress } from "@/features/catch-up";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { isPlatformId, platformLabel } from "@/lib/social/platforms";
import { recordJourney } from "@/lib/journey";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { loadAnswerQueue, waitingGroups } from "./answer-queue";
import { RefreshEvery } from "./refresh-every";
import { PRIMARY } from "./setup-frame";
import { TrustBadge } from "./trust-badge";
import { WaitingRows } from "./waiting-rows";

/** Each look's first view, per platform (Staff → Customers' timeline); never stops the page. */
function seen(
  db: ServiceClient,
  tenant: { id: string; userId: string; organizationId: string },
  platform: string,
  look: "connecting" | "reading" | "missed" | "failed",
  waiting?: number,
): Promise<void> {
  return recordJourney(db, {
    userId: tenant.userId,
    organizationId: tenant.organizationId,
    tenantId: tenant.id,
    step: "new_platform_viewed",
    details: { platform, look, ...(waiting === undefined ? {} : { waiting }) },
    once: `new_platform:${tenant.id}:${platform}:${look}`,
  });
}

/** A platform connected moments ago whose read hasn't started yet. */
const READ_STARTS_MS = 2 * 60_000;

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-[560px] flex-col gap-4 px-4 py-6 md:py-10">
      {children}
    </main>
  );
}

function Title({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
        {title}
      </h1>
      <p className="text-ink-2 text-[14px]">{sub}</p>
    </div>
  );
}

function Waiting({ platform }: { platform: string }) {
  return (
    <div className="flex items-center gap-3 py-2" aria-hidden>
      <PlatformMark platform={platform} size={40} />
      <svg width="40" height="27" viewBox="0 0 24 16" className="bee-bob">
        <BeeBody />
      </svg>
    </div>
  );
}

const SECOND =
  "border-line bg-surface hover:border-honey inline-flex min-h-11 items-center justify-center rounded-xl border px-4 text-sm font-semibold";

const SLOW = (
  <p className="text-ink-2 text-sm">
    Taking longer than usual. You can keep going:{" "}
    <Link href="/inbox" className="link-inline">
      Go to my Inbox
    </Link>
    , it shows there when it’s ready.
  </p>
);

/**
 * /catch-up/new?platform=tiktok: after the card, the platform they paid for gets the first
 * platform's screens (board "After the card: platform 2's own 'Answer these N now'", approved
 * 2 Dec). Connecting, then "Reading your last 30 days on TikTok…", then "Here's what you missed on
 * TikTok" with Answer these N now (the Worker Bee chat for that platform) and Go to my Inbox.
 */
export async function NewPlatformView({
  platform: raw,
  failed = false,
}: {
  platform: unknown;
  /** The sign-in came back with an error. */
  failed?: boolean;
}) {
  const tenant = await getCurrentTenant();
  const platform = typeof raw === "string" && isPlatformId(raw) ? raw : null;
  const label = platform ? platformLabel(platform) : "your platform";
  if (!platform) {
    return (
      <Frame>
        <Title title="Nothing to show here" sub="Your Inbox has everything that’s waiting." />
        <Link href="/inbox" className={cn(PRIMARY, "self-start no-underline")}>
          Go to my Inbox
        </Link>
      </Frame>
    );
  }
  const db = getServiceClient();
  const now = new Date();
  const { data: account } = await db
    .from("social_accounts")
    .select("id, created_at")
    .eq("tenant_id", tenant.id)
    .eq("platform", platform)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!account && failed) {
    await seen(db, tenant, platform, "failed");
    return (
      <Frame>
        <Title
          title={`${label} didn’t connect`}
          sub="Your plan is all set. Try connecting it again from your connected accounts."
        />
        <div className="flex flex-col gap-2 sm:flex-row">
          <Link href="/settings/accounts" className={cn(PRIMARY, "no-underline")}>
            Try {label} again
          </Link>
          <Link href="/inbox" className={cn(SECOND, "no-underline")}>
            Go to my Inbox
          </Link>
        </div>
      </Frame>
    );
  }

  // Back from the sign-in: the account is on its way.
  if (!account) {
    await seen(db, tenant, platform, "connecting");
    return (
      <Frame>
        <Title title={`Connecting ${label}…`} sub="This takes a few seconds." />
        <Waiting platform={platform} />
        <RefreshEvery slow={SLOW} />
      </Frame>
    );
  }

  const progress = await loadCatchUpProgress(db, tenant.id, now);
  const own = progress && progress.platform === platform ? progress : null;
  const fresh = now.getTime() - Date.parse(account.created_at) < READ_STARTS_MS;
  // Reading the last 30 days (the first platform's reading screen, here for this one).
  if ((own && own.phase !== "ready") || (!own && fresh)) {
    await seen(db, tenant, platform, "reading");
    return (
      <Frame>
        <Title title={`Reading your last 30 days on ${label}…`} sub="About two minutes." />
        <Waiting platform={platform} />
        {own && (
          <p className="border-line bg-surface m-0 rounded-2xl border px-4 py-3 text-sm">
            <b className="font-semibold tabular-nums">{own.commentsFound}</b> comment
            {own.commentsFound === 1 ? "" : "s"} ·{" "}
            <b className="font-semibold tabular-nums">{own.messagesFound}</b> message
            {own.messagesFound === 1 ? "" : "s"} found so far
          </p>
        )}
        <RefreshEvery slowAfterMs={4 * 60_000} slow={SLOW} />
      </Frame>
    );
  }

  const queue = await loadAnswerQueue(db, tenant.id, now, platform);
  const groups = waitingGroups(queue, now);
  const n = queue.length;
  const mayAnswer = can(tenant.role, "replies.approve");
  await seen(db, tenant, platform, "missed", n);
  return (
    <Frame>
      <Title title={`Here’s what you missed on ${label}`} sub="The last 30 days." />
      {n > 0 ? (
        <WaitingRows groups={groups} />
      ) : (
        <p className="border-success/30 bg-success-soft text-success m-0 rounded-2xl border px-4 py-3 text-sm font-medium">
          ✓ Nothing is waiting on {label}. Waggle answers new messages there from now on.
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        {n > 0 && mayAnswer && (
          <Link
            href={`/catch-up/reply?again=1&platform=${platform}`}
            className={cn(PRIMARY, "no-underline")}
          >
            Answer {n === 1 ? "this one" : `these ${n}`} now
          </Link>
        )}
        <Link href="/inbox" className={cn(n > 0 && mayAnswer ? SECOND : PRIMARY, "no-underline")}>
          Go to my Inbox
        </Link>
      </div>
      <TrustBadge />
    </Frame>
  );
}
