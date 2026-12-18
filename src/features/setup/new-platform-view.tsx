import Link from "next/link";
import { BeeBody } from "@/components/app/bee";
import { PlatformMark } from "@/components/app/platform-mark";
import { cn } from "cn";
import { getCurrentTenant } from "@/features/tenants";
import { isPlatformId, platformLabel } from "@/lib/social/platforms";
import { loadNewPlatform } from "./new-platform-data";
import { RefreshEvery } from "./refresh-every";
import { PRIMARY } from "./setup-frame";
import { TrustBadge } from "./trust-badge";
import { WaitingRows } from "./waiting-rows";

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
  await getCurrentTenant();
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
  const screen = await loadNewPlatform(platform, failed);

  if (screen.look === "failed") {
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
  if (screen.look === "connecting") {
    return (
      <Frame>
        <Title title={`Connecting ${label}…`} sub="This takes a few seconds." />
        <Waiting platform={platform} />
        <RefreshEvery slow={SLOW} />
      </Frame>
    );
  }

  // Reading the last 30 days (the first platform's reading screen, here for this one).
  if (screen.look === "reading") {
    const { found } = screen;
    return (
      <Frame>
        <Title title={`Reading your last 30 days on ${label}…`} sub="About two minutes." />
        <Waiting platform={platform} />
        {found && (
          <p className="border-line bg-surface m-0 rounded-2xl border px-4 py-3 text-sm">
            <b className="font-semibold tabular-nums">{found.comments}</b> comment
            {found.comments === 1 ? "" : "s"} ·{" "}
            <b className="font-semibold tabular-nums">{found.messages}</b> message
            {found.messages === 1 ? "" : "s"} found so far
          </p>
        )}
        <RefreshEvery slowAfterMs={4 * 60_000} slow={SLOW} />
      </Frame>
    );
  }

  const { waiting: n, groups, mayAnswer } = screen;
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
