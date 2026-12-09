import Link from "next/link";
import { ChevronRight, X } from "lucide-react";
import { ActionLink } from "@/components/app/action-link";
import { PlatformMark } from "@/components/app/platform-mark";
import { buttonVariants } from "@/components/ui/button";
import { getCurrentTenant } from "@/features/tenants";
import { platformLabel } from "@/lib/social/platforms";
import { createServerSupabase } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { dismissCatchUp } from "./actions";
import { loadCatchUp } from "./data";
import { atHandle, todayCatchUpCopy } from "./first-connect-copy";
import { loadCatchUpProgress, loadReveal } from "./reveal-data";
import type { CatchUpPhase } from "./reveal-data";
import { accountHandle, catchUpCopy, pullsPastDms } from "./rules";

function DismissButton({ id }: { id: string }) {
  return (
    <form action={dismissCatchUp} className="absolute top-3 right-3">
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        aria-label="Dismiss"
        className={buttonVariants({ variant: "quiet", size: "icon" })}
      >
        <X className="size-[18px]" aria-hidden />
      </button>
    </form>
  );
}

/** What Today's catch-up shows, loaded once so the card (computer) and the row (phone) share it. */
export type CatchUpView =
  | {
      kind: "progress";
      id: string;
      platform: string;
      phase: CatchUpPhase;
      copy: { title: string; line: string; link: string };
      href: string;
    }
  | {
      kind: "summary";
      id: string;
      platform: string;
      finished: boolean;
      copy: ReturnType<typeof catchUpCopy>;
    };

export async function loadCatchUpView(): Promise<CatchUpView | null> {
  const tenant = await getCurrentTenant();
  const supabase = await createServerSupabase();
  const summary = await loadCatchUp(supabase, tenant.id);
  if (!summary) return null;

  const service = getServiceClient();
  const progress = await loadCatchUpProgress(service, tenant.id);
  if (progress && progress.catchUpId === summary.id) {
    const reveal = progress.phase === "ready" ? await loadReveal(service, tenant.id) : null;
    const copy = todayCatchUpCopy({
      phase: progress.phase,
      handle: atHandle(progress.handle, platformLabel(progress.platform)),
      waiting: reveal?.waiting ?? progress.waiting,
      draftsReady: reveal?.draftsReady ?? 0,
    });
    // Hotfix 8 Dec: in the app, never onboarding's step 2 again. What's still waiting is in the
    // Inbox; with nothing waiting, the messages too old to answer.
    const waiting = reveal?.waiting ?? progress.waiting;
    return {
      kind: "progress",
      id: summary.id,
      platform: progress.platform,
      phase: progress.phase,
      copy,
      href: waiting > 0 ? "/inbox" : "/inbox/missed",
    };
  }

  return {
    kind: "summary",
    id: summary.id,
    platform: summary.platform,
    finished: summary.finished,
    copy: catchUpCopy({
      handle: accountHandle(summary.username, platformLabel(summary.platform)),
      finished: summary.finished,
      comments: summary.comments,
      dms: summary.dms,
      missed: summary.missed,
      pullsDms: pullsPastDms(summary.platform),
    }),
  };
}

/**
 * Today, right after the first connect (approved 19 Nov): what Waggle caught up on, and the DMs
 * too old to answer. Dismissable; nothing shows once dismissed. With first connect (board
 * approved 20 Nov) it is the way back to the reveal: "Waggle is catching up on @x" while reading,
 * then "Your inbox catch-up is ready" until the reveal is seen.
 */
export async function CatchUpCard() {
  const view = await loadCatchUpView();
  return view ? <CatchUpCardView view={view} /> : null;
}

/**
 * The card. HIG part 2 (8 Dec): Today's one honey button is Approve and send, so "See what you
 * missed" and "Review drafts" are outlined.
 */
export function CatchUpCardView({ view }: { view: CatchUpView }) {
  if (view.kind === "progress") {
    const { copy } = view;
    return (
      <section className="card relative p-6" aria-labelledby="catch-up-title">
        <DismissButton id={view.id} />
        <div className="flex items-center gap-3 pr-10">
          <PlatformMark platform={view.platform} size={32} />
          <h2 id="catch-up-title" className="section-title">
            {copy.title}
          </h2>
        </div>
        <p className="text-ink-2 mt-2 text-[15px]">{copy.line}</p>
        {view.phase === "ready" ? (
          <Link href={view.href} className={`${buttonVariants({ variant: "secondary" })} mt-4`}>
            {copy.link}
          </Link>
        ) : (
          <ActionLink href={view.href} className="mt-3 inline-flex">
            {copy.link}
          </ActionLink>
        )}
      </section>
    );
  }

  const { copy } = view;
  return (
    <section className="card relative p-6" aria-labelledby="catch-up-title">
      <DismissButton id={view.id} />

      <div className="flex items-center gap-3 pr-10">
        <PlatformMark platform={view.platform} size={32} />
        <h2 id="catch-up-title" className="section-title">
          {copy.title}
        </h2>
      </div>

      <ul className="mt-3 flex flex-col gap-1.5 text-[15px]">
        {copy.lines.map((line) => (
          <li key={line} className="text-ink-2">
            {line}
          </li>
        ))}
      </ul>

      {view.finished && (
        <>
          <Link href="/inbox" className={`${buttonVariants({ variant: "secondary" })} mt-4`}>
            Review drafts
          </Link>
          <p className="meta mt-2">Replies only count toward your plan when you approve them.</p>
        </>
      )}

      {copy.missedTitle && copy.missedLink && (
        <div className="border-line mt-5 border-t pt-4">
          <h3 className="text-[15px] font-semibold">{copy.missedTitle}</h3>
          <p className="text-ink-2 mt-1 text-sm">
            These DMs are older than 24 hours. Instagram and Facebook only let a business reply
            within 24 hours of the customer’s last message, so Waggle shows them but doesn’t draft.
            From now on, Waggle drafts new DMs as they arrive.
          </p>
          <ActionLink href="/inbox/missed" className="mt-3 inline-flex">
            {copy.missedLink}
          </ActionLink>
        </div>
      )}
    </section>
  );
}

/**
 * Today on a phone (HIG part 2, approved 8 Dec, "Today as one grouped list"): the catch-up as the
 * first row of the grouped list, the whole row opening it (›), with its × to dismiss. Only the
 * first-connect catch-up is a row; the older summary stays a card.
 */
export function CatchUpRow({ view }: { view: Extract<CatchUpView, { kind: "progress" }> }) {
  return (
    <li className="flex items-center">
      <Link
        href={view.href}
        aria-label={`${view.copy.title}. ${view.copy.link}`}
        className="text-ink flex min-h-14 min-w-0 flex-1 items-center gap-3 py-3 pl-4 no-underline"
      >
        <PlatformMark platform={view.platform} size={28} />
        <span className="min-w-0 flex-1">
          <b className="block text-[15px] font-semibold">{view.copy.title}</b>
          <span className="text-ink-3 block text-[13px]">{view.copy.line}</span>
        </span>
        <ChevronRight className="text-ink-3 size-[18px] shrink-0" aria-hidden />
      </Link>
      <form action={dismissCatchUp} className="shrink-0 pr-1">
        <input type="hidden" name="id" value={view.id} />
        <button
          type="submit"
          aria-label="Dismiss"
          className={buttonVariants({ variant: "quiet", size: "icon" })}
        >
          <X className="size-[18px]" aria-hidden />
        </button>
      </form>
    </li>
  );
}
