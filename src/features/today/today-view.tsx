import { viewerTimeZone } from "@/lib/time/viewer-zone";

import Link from "next/link";

import { Suspense } from "react";

import { BookOpen, ChevronRight } from "lucide-react";

import { ActionLink } from "@/components/app/action-link";

import { Bee } from "@/components/app/bee";

import { PlatformMark } from "@/components/app/platform-mark";

import { StateLabel } from "@/components/app/state-mark";

import { buttonVariants } from "@/components/ui/button";

import {
  CaughtUpCard,
  CHIP_TONE_CLASS,
  chipTone,
  decideDraft,
  loadTodayActivity,
  messageWords,
  reasonChip,
  REPLY_MAX,
  sendAllReadyAction,
  SendingProgress,
  undoApprovalAction,
  UNDO_WINDOW_MS,
} from "@/features/approvals";

import {
  CatchUpCardView,
  CatchUpRow,
  loadCatchUpView,
  TopQuestionsNotice,
} from "@/features/catch-up";

import { can } from "@/features/orgs";

import { PostApprovals } from "@/features/publishing";

import { areInLine, loadPriceTip, ReadyLine } from "@/features/setup";

import { quietPathEnabled } from "@/lib/flags/quiet-path";

import { getCurrentTenant } from "@/features/tenants";

import { AutomationsWeek } from "@/features/automations";
import { WeekCard } from "@/features/weekly";

import { platformLabel } from "@/lib/social/platforms";

import { createServerSupabase, getCurrentUser } from "@/lib/supabase/server";

import { loadToday } from "./data";

import { Greeting, LocalWhen, TodayDate } from "./greeting";

import { ReadyList, type ReadyItem } from "./ready-list";

import {
  firstName,
  joinNames,
  leadsLine,
  onlyYouLine,
  shortAgo,
  sinceYesterdayLine,
} from "./today";

const SHOWN = 8;

const KIND_WORD: Record<string, string> = {
  dm: "DM",

  comment: "comment",

  review: "review",

  call: "call",
};

const where = (platform: string, kind: string) =>
  `${platformLabel(platform)} ${KIND_WORD[kind] ?? ""}`.trim();

function Tile({
  href,

  chip,

  tone,

  count,

  line,

  strong,
}: {
  href: string;

  chip: string;

  tone: string;

  count: number;

  line: string;

  strong?: boolean;
}) {
  return (
    <Link
      href={href}

      className={`card text-ink block p-[22px] no-underline ${strong ? "border-honey ring-honey ring-1" : ""}`}
    >
      <span className="flex items-center justify-between">
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{chip}</span>

        <ChevronRight className="text-ink-3 size-[18px]" aria-hidden />
      </span>

      <span className="font-display mt-4 mb-1 block text-[44px] leading-none font-semibold">
        {count}
      </span>

      <span className="text-ink-2 block text-sm">{line}</span>
    </Link>
  );
}

/** Today, the home (T71, design "1 · Today"). */

export async function TodayView() {
  const tenant = await getCurrentTenant();

  const [supabase, user] = await Promise.all([createServerSupabase(), getCurrentUser()]);

  const now = new Date();

  const data = await loadToday(supabase, tenant.id, now);

  const canSend = can(tenant.role, "replies.approve");

  const chips = data.onlyYou.map((e) => reasonChip(e));

  const name = firstName(user.user_metadata?.full_name);

  const onlyYouRows: OnlyYouRow[] = data.onlyYou.slice(0, SHOWN).map((e, i) => ({
    itemId: e.itemId,
    platform: e.platform,
    name: e.authorName ?? "Someone",
    chip: chips[i],
    text: e.text.trim() ? `"${e.text}"` : messageWords(e.text, e.attachments ?? []),
    ago: shortAgo(e.receivedAt, now),
  }));

  const ready: ReadyItem[] = data.ready.slice(0, SHOWN).flatMap((e) =>
    e.draft
      ? [
          {
            itemId: e.itemId,

            draftId: e.draft.id,

            name: e.authorName ?? "Someone",

            platform: e.platform,

            where: where(e.platform, e.kind),

            ago: shortAgo(e.receivedAt, now),

            text: e.text,

            media: messageWords(e.text, e.attachments ?? []),

            reply: e.draft.editedBody ?? e.draft.body,

            source: e.draft.facts[0] ?? null,
          },
        ]
      : [],
  );

  const noAccounts = data.accounts.length === 0;

  const nothingWaiting = data.ready.length === 0 && data.onlyYou.length === 0;

  const quietWeek = data.week.answered === 0 && data.week.leads === 0 && data.week.spamHidden === 0;

  const activity =
    nothingWaiting && !noAccounts
      ? await loadTodayActivity(supabase, tenant.id, new Date(), 5, await viewerTimeZone())
      : [];

  // Connected, but nothing has happened yet (approved 16 Nov, state A2): no tiles of zeros.

  const quiet =
    !noAccounts &&
    nothingWaiting &&
    activity.length === 0 &&
    data.answeredOnItsOwn === 0 &&
    data.newLeads.length === 0 &&
    quietWeek;

  const watching = [
    ...new Set(data.accounts.filter((a) => a.working).map((a) => platformLabel(a.platform))),
  ];

  // Combined onboarding, part 2 (approved 5 Dec): Walter's Today for the content area (the tab bar
  // and app shell are part 4). His three tiles, the top reply with Approve and send, and the
  // prices tip when people asked about price and Waggle doesn't know them.
  const walter = quietPathEnabled() && !noAccounts;

  const [postsThisWeek, priceTip] = walter
    ? await Promise.all([
        countPostsThisWeek(supabase, tenant.id, now),
        loadPriceTip(tenant.id, now),
      ])
    : [0, null];

  const areIn = walter ? areInLine(watching) : null;

  // First connect's catch-up (19/20 Nov), loaded once: a card on a computer; on a phone the
  // first-connect one is the first row of the grouped list (HIG part 2, approved 8 Dec).
  const catchUp = noAccounts ? null : await loadCatchUpView();
  const catchUpRow = catchUp?.kind === "progress" ? catchUp : null;

  // HIG part 2 (approved 8 Dec, "Today as one grouped list"): on a phone the tiles are rows of
  // one grouped panel (hairlines, count, ›). The computer keeps the tiles.
  const phoneRows: PhoneRow[] = walter
    ? [
        { href: "/inbox", title: "New messages", count: data.ready.length + data.onlyYou.length },
        { href: "#ready", title: "Drafts to approve", count: data.ready.length, strong: true },
        { href: "/posts", title: "Posts this week", count: postsThisWeek },
      ]
    : quiet
      ? []
      : [
          {
            href: "/contacts/leads",
            title: "New leads",
            line: leadsLine(data.newLeads),
            count: data.newLeads.length,
          },
          {
            href: "#ready",
            title: "Ready to send",
            line: data.ready.length
              ? "Replies Waggle wrote from your answers. Read, tap Send, done."
              : "Nothing waiting. Waggle sent what it could.",
            count: data.ready.length,
            strong: data.ready.length > 0,
          },
          {
            href: "#only-you",
            title: "Only you can answer",
            line: onlyYouLine(chips),
            count: data.onlyYou.length,
          },
        ];

  return (
    <main className="mx-auto flex w-full max-w-[1320px] flex-col gap-7 px-4 py-6 md:px-6 md:py-9">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-ink-3 mb-1.5 text-sm">
            <TodayDate />
          </p>

          <h1 className="font-display text-[30px] leading-tight font-semibold tracking-[-0.6px] md:text-[36px]">
            <Greeting name={name} />
          </h1>

          {!noAccounts && (
            <p className="text-ink-2 mt-2 text-base">
              {areIn
                ? areIn
                : quiet
                  ? "Waggle is ready. Nothing has come in yet."
                  : sinceYesterdayLine(data.answeredOnItsOwn, data.newLeads.length)}
            </p>
          )}
        </div>

        {!noAccounts && !quiet && (
          <Link href="/insights/work?period=7" className={buttonVariants({ variant: "secondary" })}>
            See everything Waggle did
          </Link>
        )}
      </div>

      {!noAccounts && <ReadyLine />}

      {/* First connect (approved 19 Nov): what Waggle caught up on, until dismissed. On a phone
          the first-connect catch-up is a row of the grouped list below instead. */}
      {catchUp &&
        (catchUpRow ? (
          <div className="hidden md:contents">
            <CatchUpCardView view={catchUp} />
          </div>
        ) : (
          <CatchUpCardView view={catchUp} />
        ))}

      {/* Busy accounts (20 Nov): the customers' top questions came in after setup's step 3. */}
      {!noAccounts && <TopQuestionsNotice />}

      {/* Spaced-out sending (20 Nov): "Sending 3 of 20…" while approved replies go out. */}
      {!noAccounts && (
        <Suspense fallback={null}>
          <SendingProgress tenantId={tenant.id} />
        </Suspense>
      )}
      {/* Posts Round 5, part 2: an Editor's post waiting for the Owner's OK (or sent back). */}
      {!noAccounts && (
        <Suspense fallback={null}>
          <PostApprovals />
        </Suspense>
      )}

      {noAccounts ? (
        // A brand with nothing connected: one clear next step, not a page of zeros.

        <section
          aria-labelledby="setup-title"

          className="card flex flex-wrap items-center gap-x-10 gap-y-5 px-6 py-8 md:px-10"
        >
          <Bee scene="resting" className="-my-2" />

          <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-2">
            <h2 id="setup-title" className="display-title">
              Let&apos;s get Waggle answering
            </h2>

            <p className="text-ink-2">
              Five short steps: your business, where customers message you, your top answers, a few
              practice messages, and how replies go out. Each one can wait. About five minutes.
            </p>

            <div className="mt-2 flex flex-wrap gap-2">
              <Link href="/setup" className={buttonVariants({ variant: "primary" })}>
                Set up Waggle
              </Link>

              {/* Into setup's Connect step, so the first connect reads the inbox (20 Nov). */}
              <Link href="/connect" className={buttonVariants({ variant: "secondary" })}>
                Just connect an account
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <>
          {(catchUpRow || phoneRows.length > 0) && (
            <GroupPanel className="md:hidden">
              <ul className="divide-line flex flex-col divide-y">
                {catchUpRow && <CatchUpRow view={catchUpRow} />}
                {phoneRows.map((r) => (
                  <PhoneTileRow key={r.title} row={r} />
                ))}
              </ul>
            </GroupPanel>
          )}

          {walter && (
            <div className="hidden grid-cols-3 gap-3 md:grid">
              <WalterTile
                href="/inbox"
                count={data.ready.length + data.onlyYou.length}
                line="New messages"
              />
              <WalterTile href="#ready" count={data.ready.length} line="Drafts to approve" strong />
              <WalterTile href="/posts" count={postsThisWeek} line="Posts this week" />
            </div>
          )}

          {walter && priceTip && (
            <Link
              href="/teach/business-info"
              className="card text-ink hover:bg-subtle flex items-start gap-3 px-5 py-4 no-underline"
            >
              <BookOpen className="text-honey-text mt-0.5 size-5 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">
                <b className="block text-[15px] font-semibold">Teach Waggle your prices</b>
                <span className="text-ink-2 text-sm">{priceTip}</span>
              </span>
              <span className="action-link shrink-0 text-sm">Add prices</span>
            </Link>
          )}

          {!quiet && !walter && (
            <div className="hidden grid-cols-1 gap-4 sm:grid-cols-[repeat(auto-fit,minmax(260px,1fr))] md:grid">
              <Tile
                href="/contacts/leads"

                chip="New leads"

                tone="bg-success-soft text-success"

                count={data.newLeads.length}

                line={leadsLine(data.newLeads)}
              />

              <Tile
                href="#ready"

                chip="Ready to send"

                tone="bg-honey-tint text-honey-text"

                count={data.ready.length}

                line={
                  data.ready.length
                    ? "Replies Waggle wrote from your answers. Read, tap Send, done."
                    : "Nothing waiting. Waggle sent what it could."
                }

                strong={data.ready.length > 0}
              />

              <Tile
                href="#only-you"

                chip="Only you can answer"

                // HIG part 2 (8 Dec): not an error, so honey, not red.
                tone="bg-honey-tint text-honey-text"

                count={data.onlyYou.length}

                line={onlyYouLine(chips)}
              />
            </div>
          )}

          {/* Automations round 2 (approved 9 Dec): what automations did this week, under the
              tiles, only when something did. Streams in; never holds Today up. */}
          <Suspense fallback={null}>
            <AutomationsWeek tenantId={tenant.id} profileId={tenant.zernioProfileId} />
          </Suspense>
          <div className="flex flex-wrap items-start gap-6">
            <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-6">
              {quiet ? (
                <section
                  aria-labelledby="quiet-title"

                  className="card flex min-w-0 flex-col gap-5 px-6 py-8 md:px-10"
                >
                  <div className="flex flex-wrap items-center gap-x-10 gap-y-4">
                    <Bee scene="caught-up" className="-my-2" />

                    <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1.5">
                      <h2 id="quiet-title" className="display-title">
                        Nothing needs you yet
                      </h2>

                      <p className="text-ink-2">
                        {watching.length ? `Waggle is watching ${joinNames(watching)}. ` : ""}
                        When a customer writes, their message and Waggle&apos;s reply show up here.
                      </p>
                    </div>
                  </div>

                  <div className="border-line border-t pt-4">
                    <h3 className="text-[13px] font-semibold">What Waggle did today</h3>

                    <p className="text-ink-3 mt-1 text-sm">
                      Quiet so far. Everything Waggle handles today will be listed here.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Link href="/teach#try" className={buttonVariants({ variant: "secondary" })}>
                      Try a pretend message
                    </Link>

                    <Link href="/teach#questions" className={buttonVariants({ variant: "quiet" })}>
                      Add your top answers
                    </Link>
                  </div>
                </section>
              ) : nothingWaiting ? (
                <CaughtUpCard activity={activity} />
              ) : (
                <>
                  {ready.length > 0 && (
                    <ReadyList
                      items={walter ? ready.slice(0, 1) : ready}

                      more={Math.max(0, data.ready.length - (walter ? 1 : ready.length))}

                      sendLabel={walter ? "Approve and send" : "Send"}

                      decide={decideDraft}

                      undo={undoApprovalAction}

                      sendAll={sendAllReadyAction}

                      undoMs={UNDO_WINDOW_MS}

                      replyMax={REPLY_MAX}

                      canSend={canSend}
                    />
                  )}

                  {data.onlyYou.length > 0 && (
                    <div id="only-you" className="flex flex-col">
                      {/* A computer: the card. */}
                      <section
                        className="card hidden p-6 md:block"
                        aria-labelledby="only-you-title"
                      >
                        <h2 id="only-you-title" className="section-title">
                          Only you can answer
                        </h2>

                        <p className="text-ink-3 mt-1 text-sm">
                          Waggle never answers these on its own.
                        </p>

                        <OnlyYouRows
                          rows={onlyYouRows}
                          className="divide-line mt-3 flex flex-col divide-y"
                        />

                        {data.onlyYou.length > SHOWN && (
                          <ActionLink href="/inbox" className="mt-3 inline-flex">
                            See all {data.onlyYou.length} in the Inbox
                          </ActionLink>
                        )}
                      </section>

                      {/* A phone (HIG part 2, 8 Dec): a small label over one grouped panel. */}
                      <GroupPanel
                        label="Only you can answer"
                        note="Waggle never answers these on its own."
                        className="md:hidden"
                        after={
                          data.onlyYou.length > SHOWN ? (
                            <ActionLink href="/inbox" className="mt-2 inline-flex">
                              See all {data.onlyYou.length} in the Inbox
                            </ActionLink>
                          ) : null
                        }
                      >
                        <OnlyYouRows rows={onlyYouRows} inset />
                      </GroupPanel>
                    </div>
                  )}
                </>
              )}

              {/* Weekly check-up (board "Your week", approved 26 Nov): replaces "This week". */}
              <WeekCard tenantId={tenant.id} canCheck={canSend} gaps={data.gaps} />
            </div>

            <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-4">
              {/* The questions Waggle's answers don't cover are in "Your week" (26 Nov). */}
              <Line
                href="/teach"

                title="Teach Waggle"

                text={
                  data.gaps.length
                    ? `${data.gaps.length} ${data.gaps.length === 1 ? "question" : "questions"} to answer, in Your week.`
                    : "Your answers cover what people ask."
                }
              />

              <section className="card p-6" aria-labelledby="accounts-title">
                <h2 id="accounts-title" className="section-title">
                  Your accounts
                </h2>

                <ul className="mt-3 flex flex-col gap-2.5 text-sm">
                  {data.accounts.map((a) => (
                    <li key={a.id} className="flex items-center gap-2.5">
                      <PlatformMark platform={a.platform} size={24} />

                      <span className="flex-1 font-medium">{platformLabel(a.platform)}</span>

                      {a.working ? (
                        <StateLabel state="working">Working</StateLabel>
                      ) : (
                        <span className="inline-flex flex-wrap items-center justify-end gap-3">
                          <StateLabel state="needs">Stopped connecting</StateLabel>

                          <ActionLink href="/settings/accounts">Reconnect</ActionLink>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>

              {data.nextPost ? (
                <section className="card p-6" aria-labelledby="next-title">
                  <div className="flex items-center justify-between gap-2">
                    <h2 id="next-title" className="section-title">
                      Next post
                    </h2>

                    <ActionLink href="/posts">Plan posts</ActionLink>
                  </div>

                  <Link href="/posts" className="text-ink mt-3 block no-underline">
                    <b className="block font-semibold">{data.nextPost.title}</b>

                    <span className="text-ink-3 text-[13px]">
                      <LocalWhen iso={data.nextPost.scheduledFor} /> ·{" "}
                      {data.nextPost.platforms === 1
                        ? "1 account"
                        : `${data.nextPost.platforms} accounts`}
                    </span>
                  </Link>
                </section>
              ) : (
                <Line href="/posts" title="Next post" text="Nothing scheduled. Plan one." />
              )}
            </aside>
          </div>
        </>
      )}
    </main>
  );
}

/** Walter's Today tile: the number and one line (the middle one in honey). */

function WalterTile({
  href,
  count,
  line,
  strong = false,
}: {
  href: string;
  count: number;
  line: string;
  strong?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`card text-ink flex items-center gap-2 px-4 py-3.5 no-underline ${strong ? "border-honey ring-honey ring-1" : ""}`}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="font-display text-[30px] leading-none font-semibold">{count}</span>
        <span className="text-ink-2 text-[13px] leading-snug">{line}</span>
      </span>
      <ChevronRight className="text-ink-3 size-[18px] shrink-0" aria-hidden />
    </Link>
  );
}

/** Posts this week for Walter's tile: out in the last 7 days, or scheduled for the next 7. */

async function countPostsThisWeek(
  db: Awaited<ReturnType<typeof createServerSupabase>>,
  tenantId: string,
  now: Date,
): Promise<number> {
  const week = 7 * 86_400_000;
  const [out, ahead] = await Promise.all([
    db
      .from("posts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .gte("published_at", new Date(now.getTime() - week).toISOString()),
    db
      .from("posts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .is("published_at", null)
      .gte("scheduled_for", now.toISOString())
      .lte("scheduled_for", new Date(now.getTime() + week).toISOString()),
  ]);
  return (out.count ?? 0) + (ahead.count ?? 0);
}

/** A side card with nothing to show: one line, so empty cards don't stretch the page. */

function Line({ href, title, text }: { href: string; title: string; text: string }) {
  return (
    <Link
      href={href}

      className="card text-ink hover:bg-subtle flex items-center gap-3 px-5 py-4 no-underline transition-colors duration-150"
    >
      <span className="min-w-0 flex-1">
        <b className="block text-[15px] font-semibold">{title}</b>

        <span className="text-ink-3 text-sm">{text}</span>
      </span>

      <ChevronRight className="text-ink-3 size-[18px] shrink-0" aria-hidden />
    </Link>
  );
}

type OnlyYouRow = {
  itemId: string;
  platform: string;
  name: string;
  chip: string;
  text: string;
  ago: string;
};

/**
 * "Only you can answer" rows (HIG part 2, 8 Dec): 56px+, ending in ›; the chip is honey for an
 * upset customer or bad review, red only for an error ("Couldn't send").
 */
function OnlyYouRows({
  rows,
  className = "divide-line flex flex-col divide-y",
  inset = false,
}: {
  rows: OnlyYouRow[];
  className?: string;
  inset?: boolean;
}) {
  return (
    <ul className={className}>
      {rows.map((r) => (
        <li key={r.itemId}>
          <Link
            href={`/inbox/items/${r.itemId}`}
            className={`text-ink flex min-h-14 items-center gap-3.5 py-3 no-underline ${inset ? "px-4" : ""}`}
          >
            <PlatformMark platform={r.platform} size={32} />

            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold">
                {r.name}

                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${CHIP_TONE_CLASS[chipTone(r.chip)]}`}
                >
                  {r.chip}
                </span>
              </span>

              <span className="text-ink-2 mt-1 block truncate text-sm">{r.text}</span>
            </span>

            <span className="text-ink-3 shrink-0 text-[13px]">{r.ago}</span>

            <ChevronRight className="text-ink-3 size-[18px] shrink-0" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}

type PhoneRow = { href: string; title: string; count: number; line?: string; strong?: boolean };

/**
 * Today on a phone (HIG part 2, approved 8 Dec): a small label above one rounded panel, hairlines
 * between rows, like iPhone Settings.
 */
function GroupPanel({
  label,
  note,
  after,
  className,
  children,
}: {
  label?: string;
  note?: string;
  after?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={label} className={`flex flex-col ${className ?? ""}`}>
      {label && <h2 className="text-ink-3 px-4 pb-1.5 text-[13px] font-semibold">{label}</h2>}
      <div className="bg-surface border-line overflow-hidden rounded-xl border">{children}</div>
      {note && <p className="text-ink-3 px-4 pt-1.5 text-[13px]">{note}</p>}
      {after}
    </section>
  );
}

/** One of Today's tiles as a grouped-list row: the words, the count, ›. */
function PhoneTileRow({ row }: { row: PhoneRow }) {
  return (
    <li>
      <Link
        href={row.href}
        className="text-ink flex min-h-14 items-center gap-3 px-4 py-3 no-underline"
      >
        <span className="min-w-0 flex-1">
          <b className="block text-[15px] font-semibold">{row.title}</b>
          {row.line && <span className="text-ink-3 block text-[13px]">{row.line}</span>}
        </span>
        <b
          className={`font-display text-[20px] leading-none font-semibold ${row.strong ? "text-honey-text" : ""}`}
        >
          {row.count}
        </b>
        <ChevronRight className="text-ink-3 size-[18px] shrink-0" aria-hidden />
      </Link>
    </li>
  );
}
