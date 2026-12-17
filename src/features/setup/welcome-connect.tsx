import Link from "next/link";
import { BeforeConnectSheet } from "./before-connect-sheet";
import type { ReactNode } from "react";
import { cn } from "cn";
import { BrandMark, PlatformMark } from "@/components/app/platform-mark";
import { StateMark } from "@/components/app/state-mark";
import {
  connectAccount,
  ConnectAsk,
  finishStartedLine,
  unfinishedBesideFinish,
  UnfinishedNote,
  type UnfinishedConnect,
} from "@/features/accounts";
import { InAppGuard } from "@/features/auth";
import { pullsPastDms } from "@/features/catch-up";
import { recordInAppSwitch } from "@/features/tenants";
import { statusOf, SWITCHABLE, type PlatformStatuses } from "@/features/platforms";
import {
  hasLiveComments,
  isConnectable,
  PLATFORM_IDS,
  PLATFORMS,
  platformLabel,
  type PlatformId,
} from "@/lib/social/platforms";
import { connectHint } from "@/lib/social/connect-hints";
import { connectFirstAccount } from "./actions";
import { ConnectSubmit, ConnectTileSubmit } from "./connect-pending";
import {
  metaBlockedHere,
  usableHere,
  type Device,
  type InApp,
  isSwitchPlatform,
  type SwitchPlatform,
} from "./connect-help";
import {
  BEFORE_CONNECT,
  BeforeConnect,
  ConnectProblemBox,
  FreeFullCard,
  SwitchedConnect,
} from "./connect-step-parts";
import type { ConnectProblem } from "./first-connect";
import { SwitchedLine } from "./switched-line";
import { InAppGate } from "./in-app-gate";
import { showsTryFirst } from "./try-first";
import { combsFilled } from "./card-first";
import { SetupCombs } from "./combs";
import { PRIMARY } from "./setup-frame";
import { OnboardingSteps, TrustBand } from "./onboarding-steps";
import { ConnectHelpSheet } from "./connect-help-sheet";
import { belowTiles, laterNoteShows, TRY_FIRST_CARD, TRY_FIRST_HREF } from "./connect-below";

// Setup step 1, Connect (/welcome; Walter's flow, approved 20 Nov): the 4 main places first,
// Facebook and Instagram marked "Best results" (the only ones whose past DMs Zernio replays), then
// "See all N platforms" (board "Connect, step-2 platforms only", v2 approved 21 Nov). Only
// platforms whose last 30 days the first-connect read fills step 2 with are offered; Coming soon
// ones (Staff → Platforms) that would too come last, greyed. The rest (Google reviews, WhatsApp,
// Pinterest…) are connected after setup, in Settings: one quiet line says so. Every card the same
// size.
// Uses the normal connect (SocialProvider through accounts' connectAccount); with no business
// yet, connectFirstAccount makes it first (named later, decision 6).

const MAIN: PlatformId[] = ["facebook", "instagram", "tiktok", "linkedin"];
/** Walter's Connect: the first row is the suggested one (honey). */
const SUGGESTED = "facebook";
// One requirement line per tile, its connect hint (HIG pass, 7 Dec): Facebook's "Tick your
// business Page…" lives on the connect-problem screen (ConnectProblemBox), not on the tile.

/** Platforms that connect through a sign-in and come back here, with their switch. */
function oauthPlatforms(statuses: PlatformStatuses, status: "available" | "soon"): PlatformId[] {
  return PLATFORM_IDS.filter(
    (id) =>
      isConnectable(id) && PLATFORMS[id].connect === "oauth" && statusOf(statuses, id) === status,
  );
}

/** The first-connect read fills step 2 here: past comments, or past DMs (the read's own rule). */
const fillsStepTwo = (id: string): boolean => hasLiveComments(id) || pullsPastDms(id);
/** A Coming soon platform that would fill step 2 once it's on. */
const wouldFillStepTwo = (id: string): boolean =>
  fillsStepTwo(id) || (id in PLATFORMS && PLATFORMS[id as PlatformId].inbox.comments);

/** "X" for twitter; the Staff → Platforms name for the ones Waggle can't connect yet. */
function labelOf(id: string): string {
  if (id === "twitter") return "X";
  if (id in PLATFORMS) return platformLabel(id);
  return SWITCHABLE.find((p) => p.id === id)?.label ?? id;
}

/** What's needed before connecting (7 Dec), else what Waggle does there. */
const lineOf = (id: string): string =>
  connectHint(id)?.needs ?? (id in PLATFORMS ? PLATFORMS[id as PlatformId].line : "");

function ConnectTile({
  id,
  label,
  suggested,
  available,
  connected,
  hasBrand,
}: {
  id: string;
  label: string;
  suggested?: boolean;
  available: boolean;
  connected: boolean;
  hasBrand: boolean;
}) {
  const line = !available ? "Coming soon" : connected ? "Connected" : lineOf(id);
  const inner = (
    <>
      {id in PLATFORMS ? (
        <PlatformMark platform={id} size={36} />
      ) : (
        <BrandMark brand={id} size={36} />
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
        <b className="text-[15px] font-semibold">{label}</b>
        {available ? (
          <span className={cn("text-[13px]", connected ? "text-success" : "text-ink-2")}>
            {line}
          </span>
        ) : (
          <span className="text-ink-3 inline-flex items-center gap-1.5 text-[13px]">
            <StateMark state="soon" />
            Coming soon
          </span>
        )}
      </span>
      {available && !connected && (
        <span
          aria-hidden
          className={cn(
            "inline-flex min-h-9 shrink-0 items-center rounded-lg px-3.5 text-[13px] font-semibold",
            suggested ? "bg-honey text-[#17140F]" : "border-line-strong bg-surface border",
          )}
        >
          Connect
        </span>
      )}
    </>
  );
  // Walter's rows: logo, name and line, Connect on the right; the suggested one in honey.
  const box = cn(
    "flex w-full items-center gap-3 rounded-[14px] border px-3.5 py-3 text-left",
    suggested && available && !connected
      ? "border-honey bg-honey-tint/60"
      : "border-line bg-surface",
  );
  // Coming soon (23 Nov): a dashed card with the dashed hexagon, not a faded one.
  if (!available || connected) {
    return (
      <div
        className={cn(box, !available && "border-line-strong border-dashed")}
        aria-disabled={!available || undefined}
      >
        {inner}
      </div>
    );
  }
  const tap = cn(
    box,
    "hover:border-honey min-h-[68px] cursor-pointer transition-colors duration-150",
  );
  // Instagram, Facebook and TikTok (9 Dec): "Before you connect" first, in place (23 Nov).
  if (BEFORE_CONNECT.has(id)) {
    return (
      <Link
        href={`/connect?before=${id}`}
        scroll={false}
        aria-label={`Connect ${label}`}
        className={cn(tap, "text-ink no-underline")}
      >
        {inner}
      </Link>
    );
  }
  return (
    <form action={hasBrand ? connectAccount : connectFirstAccount}>
      <input type="hidden" name="platform" value={id} />
      <input type="hidden" name="back" value="/connect" />
      <ConnectTileSubmit platform={label} className={tap}>
        {inner}
      </ConnectTileSubmit>
    </form>
  );
}

/** The places that can be connected here, in Connect's order: the main ones, then the rest. */
function placesHere(statuses: PlatformStatuses, inApp: InApp | null) {
  const open = oauthPlatforms(statuses, "available");
  const available = open.filter(fillsStepTwo);
  const soon = SWITCHABLE.filter(
    (p) => statusOf(statuses, p.id) === "soon" && wouldFillStepTwo(p.id),
  ).map((p) => p.id);
  return {
    main: usableHere(
      MAIN.filter((id) => available.includes(id)),
      inApp,
    ),
    others: usableHere(
      available.filter((id) => !MAIN.includes(id)),
      inApp,
    ),
    soon,
    later: open.filter((id) => !fillsStepTwo(id)),
    total: usableHere(available, inApp).length + soon.length,
  };
}

/** Connect's rows as plain data, for the phone app. `later`: connected after setup, in Settings. */
export function connectPlaces(statuses: PlatformStatuses) {
  const { main, others, soon, later } = placesHere(statuses, null);
  const place = (platform: string) => ({
    platform,
    label: labelOf(platform),
    line: lineOf(platform),
  });
  return {
    places: main.map(place),
    suggested: main[0] === SUGGESTED ? SUGGESTED : null,
    more: others.map(place),
    soon: soon.map(place),
    later: later.map(place),
  };
}

/**
 * Your day with Waggle, screen 7 (approved 17 Dec): Connect's own rows on their own, none of them
 * suggested. A row goes where it goes on Connect: "Before you connect" first for Instagram, Facebook
 * and TikTok. `more`: the ones behind Show more places (null: none).
 */
export function connectRows(input: {
  statuses: PlatformStatuses;
  inApp: InApp | null;
  hasBrand: boolean;
}): { main: ReactNode; more: ReactNode } {
  const { main, others, soon } = placesHere(input.statuses, input.inApp);
  const row = (id: string, available: boolean) => (
    <div key={id} data-place={available ? id : undefined}>
      <ConnectTile
        id={id}
        label={labelOf(id)}
        available={available}
        connected={false}
        hasBrand={input.hasBrand}
      />
    </div>
  );
  return {
    main: <>{main.map((id) => row(id, true))}</>,
    more:
      others.length + soon.length > 0 ? (
        <>
          {others.map((id) => row(id, true))}
          {soon.map((id) => row(id, false))}
        </>
      ) : null,
  };
}

export function WelcomeConnect({
  cardFirst = false,
  free,
  hasBrand,
  connected,
  statuses,
  all,
  before,
  problem,
  inApp,
  device,
  unfinished = null,
  invites,
  email,
  switched = null,
  finishing = null,
}: {
  /** "Finish on my computer" (9 Dec): opened from the emailed link for this platform. */
  finishing?: string | null;
  /** Fix 8: "You're in Safari now. Connect Instagram.", once, after the one-time sign-in link. */
  switched?: string | null;
  /** Started the free month with a card: the honeycomb on top (card-first, 30 Nov). */
  cardFirst?: boolean;
  /** Kept for callers; Walter's Connect has no greeting. */
  firstName: string;
  /** On Free: how many accounts it connects (from plan settings); null when not on Free. */
  free: { accounts: number; soloAccounts: number; full: boolean } | null;
  hasBrand: boolean;
  connected: readonly string[];
  statuses: PlatformStatuses;
  /** "See all N platforms" opened. */
  all: boolean;
  /** "Before you connect" open for this platform (Instagram, Facebook or TikTok). */
  before: string | null;
  problem: ConnectProblem | null;
  /** Inside Instagram's, Facebook's, Messenger's or TikTok's browser: the tiles that would fail
   * give way to the block card. */
  inApp: InApp | null;
  device: Device;
  /** A connect that left for the sign-in and never came back: "Didn't finish?" (26 Nov). */
  unfinished?: UnfinishedConnect | null;
  /** Team invites, shown on top (the welcome page's invite list). */
  invites: ReactNode;
  email: string | undefined;
}) {
  const { main, others, soon, later, total } = placesHere(statuses, inApp);
  const shown: { id: string; available: boolean }[] = [
    ...main.map((id) => ({ id, available: true })),
    ...(all
      ? [
          ...others.map((id) => ({ id, available: true })),
          ...soon.map((id) => ({ id, available: false })),
        ]
      : []),
  ];
  const laterNames = later.slice(0, 3).map(labelOf);
  const beforeOpen =
    !inApp &&
    before &&
    BEFORE_CONNECT.has(before) &&
    main.includes(before as PlatformId) &&
    !connected.includes(before)
      ? before
      : null;
  // Connect fix 2: "How to switch (30 sec)" for Instagram, Facebook and TikTok (TikTok: launch plan
  // P1-10, 2 Dec); since option A (16 Dec) inside the "Need help connecting?" sheet.
  const meta = (["instagram", "facebook", "tiktok"] as const).filter(
    (id) => main.includes(id) && !connected.includes(id),
  );
  const lastTapped = [before, problem?.kind === "cancelled" ? problem.platform : null].find(
    (p): p is SwitchPlatform => isSwitchPlatform(p),
  );
  // Inside Instagram's or Facebook's browser, a problem with their connect (personal Instagram,
  // cancelled sign-in) shows the block card, never a Meta button that would fail here again.
  const metaProblemInApp = metaBlockedHere(problem, inApp);
  // Not for a platform that can't sign in here (Instagram or Facebook inside their own browser).
  // Opened from "Finish on my computer" for this platform: the try is being finished here, so the
  // computer's old "Didn't finish connecting?" note gives way to the finish line (9 Dec).
  const notFinishing = unfinishedBesideFinish(unfinished, finishing);
  const retry =
    notFinishing && hasBrand && usableHere([notFinishing.platform], inApp).length > 0
      ? notFinishing
      : null;
  const retryNote = retry ? (
    <UnfinishedNote
      unfinished={retry}
      label={labelOf(retry.platform)}
      other={
        <Link
          href="/connect"
          scroll={false}
          className="action-link inline-flex min-h-11 items-center text-sm"
        >
          Connect another platform
        </Link>
      }
      tryAgain={
        <form action={connectAccount}>
          <input type="hidden" name="platform" value={retry.platform} />
          <input type="hidden" name="back" value="/connect" />
          <ConnectSubmit platform={labelOf(retry.platform)} className={PRIMARY}>
            Try again
          </ConnectSubmit>
        </form>
      }
    />
  ) : null;
  const hasMore = total > main.length;
  const tiles = (
    <div className="flex flex-col gap-2 sm:gap-3">
      {/* "What happened?" (8 Dec): back from a sign-in without finishing, asked in place here;
          until then, or after ×, the "Didn't finish?" tips. */}
      {hasBrand ? (
        <ConnectAsk
          platform={null}
          initial={retry?.ask ? { attemptId: retry.id, platform: retry.platform } : null}
          back="/connect"
          fallback={retryNote}
        />
      ) : (
        retryNote
      )}
      <ul className="flex flex-col gap-2.5" aria-label="Where to connect">
        {shown.map((f, i) => (
          <li key={f.id}>
            <ConnectTile
              id={f.id}
              label={labelOf(f.id)}
              suggested={i === 0 && f.id === SUGGESTED}
              available={f.available}
              connected={connected.includes(f.id)}
              hasBrand={hasBrand}
            />
          </li>
        ))}
      </ul>
      {/* Option A (16 Dec): the "connect them after setup" note sits at the end of the opened
          "Show more places" list, only for someone looking for more places. */}
      {laterNoteShows({ later: later.length, hasMore, all }) && (
        <p className="bg-subtle text-ink-2 flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px]">
          <span className="flex shrink-0 gap-1">
            {later.slice(0, 3).map((id) => (
              <PlatformMark key={id} platform={id} size={22} />
            ))}
          </span>
          <span>
            {laterNames.join(", ")}
            {later.length > 3 ? " and more" : ""}: connect them after setup, in Settings.
          </span>
        </p>
      )}
      {hasMore && (
        <Link
          href={all ? "/connect" : "/connect?all=1"}
          scroll={false}
          className="action-link inline-flex min-h-11 items-center gap-2.5 self-start text-sm"
        >
          {all ? "Show fewer places" : "Show more places"}
          {!all && (
            <span className="flex -space-x-1.5" aria-hidden>
              {[...others, ...soon]
                .filter((id) => id in PLATFORMS)
                .slice(0, 5)
                .map((id) => (
                  <PlatformMark key={id} platform={id} size={20} />
                ))}
            </span>
          )}
        </Link>
      )}
    </div>
  );

  // The rows show unless Free is full, the personal-Instagram box is up, or nothing can connect
  // inside this app's browser.
  const freeFull = Boolean(free && (free.full || problem?.kind === "free-full"));
  const tilesShown =
    !freeFull && (inApp ? shown.length > 0 : problem?.kind !== "instagram-personal");
  const below = belowTiles({ tilesShown, tryFirst: showsTryFirst(connected) });

  return (
    <>
      {invites}
      {cardFirst && <SetupCombs on={combsFilled("connect")} />}
      {/* Walter's Connect (combined onboarding, approved 5 Dec): the 3-step bar, one account to
          start, every live place as a row, the green trust band. */}
      <section aria-labelledby="connect-title" className="flex flex-col gap-4 sm:gap-5">
        {/* One line on a phone (HIG pass, 7 Dec): only the current step's label shows there.
            "Need help?" is in the setup header (owner, 7 Dec), once per screen. */}
        <OnboardingSteps current={1} />
        <div className="flex flex-col gap-1.5">
          <h1 id="connect-title" className="page-title">
            Where do customers message you most?
          </h1>
          <p className="text-ink-2 text-[15px]">
            Connect one to start. Waggle reads its last 30 days and shows you what you missed.
          </p>
        </div>

        {/* Any app's browser (27 Nov): tries Safari or Chrome once, then a note for apps that
            don't break the connect (the breakers get the card below, from the server). */}
        <InAppGuard where="connect" record={recordInAppSwitch} />
        {switched && !inApp && <SwitchedLine text={switched} />}
        {finishing && finishing !== beforeOpen && !connected.includes(finishing) && (
          <p role="status" className="banner">
            {finishStartedLine(labelOf(finishing))}
          </p>
        )}
        {problem && problem.kind !== "free-full" && !metaProblemInApp && (
          <ConnectProblemBox
            problem={problem}
            hasBrand={hasBrand}
            finishHref={free ? "/catch-up" : "/today"}
            phone={device !== "other"}
          />
        )}
        {free && freeFull ? (
          <FreeFullCard accounts={free.accounts} soloAccounts={free.soloAccounts} />
        ) : inApp ? (
          <>
            <InAppGate app={inApp} device={device} />
            {shown.length > 0 && (
              <>
                <h2 className="text-ink-3 -mb-2 text-[13px] font-semibold">
                  Or connect these here
                </h2>
                {tiles}
              </>
            )}
          </>
        ) : problem?.kind === "instagram-personal" ? null : beforeOpen ? (
          <>
            {tiles}
            <BeforeConnectSheet>
              <BeforeConnect
                platform={beforeOpen}
                hasBrand={hasBrand}
                phone={device !== "other"}
                started={finishing === beforeOpen ? finishStartedLine(labelOf(beforeOpen)) : null}
              />
            </BeforeConnectSheet>
          </>
        ) : (
          tiles
        )}

        {/* Option A (board "Connect screen, tidier", approved 16 Dec): connect, then the trust box,
            then the other ways: a quiet card to see a day with Waggle first (until an account is in), and
            one row opening both helps in a sheet. */}
        {below.map((item) =>
          item === "trust" ? (
            <TrustBand key={item}>
              <b className="font-semibold">Nothing is ever sent without your OK.</b> Waggle only
              reads until you tell it to reply. You log in on each platform&apos;s own page. Waggle
              never sees your password.
              {free
                ? ` Free includes ${free.accounts === 1 ? "1 account" : `${free.accounts} accounts`}.`
                : ""}
            </TrustBand>
          ) : item === "try-first" ? (
            <Link
              key={item}
              href={TRY_FIRST_HREF}
              className="border-line bg-surface text-ink hover:border-honey flex min-h-11 items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm font-semibold no-underline transition-colors duration-150"
            >
              <span
                aria-hidden
                className="bg-honey h-[15px] w-[13px] shrink-0"
                style={{ clipPath: "polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%)" }}
              />
              {TRY_FIRST_CARD}
              <span aria-hidden className="text-ink-2 ml-auto font-bold">
                ›
              </span>
            </Link>
          ) : (
            <ConnectHelpSheet
              key={item}
              platforms={[...meta]}
              initial={lastTapped ?? null}
              connect={Object.fromEntries(
                meta.map((p) => [p, <SwitchedConnect key={p} platform={p} hasBrand={hasBrand} />]),
              )}
            />
          ),
        )}
      </section>
      <p className="border-line text-ink-2 border-t pt-4 text-sm">
        Joining someone&apos;s business instead? Ask them to invite{" "}
        <b className="text-ink font-semibold">{email}</b>. The invite shows up right here.
      </p>
    </>
  );
}
