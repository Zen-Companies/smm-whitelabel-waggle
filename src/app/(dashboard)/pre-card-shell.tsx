import { LogOut } from "lucide-react";
import { BottomTabs } from "@/components/app/bottom-tabs";
import { Brand } from "@/components/app/brand";
import { TimeZoneCookie } from "@/components/app/time-zone-cookie";
import { TopNav } from "@/components/app/top-nav";
import { PreCardPage, type PreCard } from "@/features/billing";
import { Feedback } from "@/features/feedback";
import { listMyOrgs, loadPendingInvites, OrgMenu, PendingInvites } from "@/features/orgs";
import { signOut } from "@/features/tenants";
import { getCurrentUser } from "@/lib/supabase/server";

/**
 * The app before the card (board "Quick tour in the Inbox before the card", approved 1 Dec): a
 * card-first Owner without a free month has no brand yet, so the usual header (which needs one)
 * is replaced by this one. On the tour: the wordmark and the app's tabs (Today, Inbox, Posts,
 * Teach Waggle; tapping one says "Start your free month to use this" in place) and, on phones,
 * the bottom tabs under the tour's card. On /plan: the wordmark, "Your plan" and Feedback.
 * Organizations and Sign out on the right. No promotion bar, no plan pop-ups, nothing that reads
 * a brand.
 */
export async function PreCardShell({ pre }: { pre: PreCard }) {
  const [user, orgs] = await Promise.all([getCurrentUser(), listMyOrgs()]);
  const invites = await loadPendingInvites(user.id);
  const tour = pre.route.kind === "tour";
  return (
    <>
      <header className="border-line bg-surface sticky top-0 z-40 border-b">
        <div className="mx-auto flex max-w-[1240px] items-center gap-x-3 px-4 md:gap-x-6 md:px-8">
          {tour ? (
            <div data-precard-nav className="flex min-w-0 flex-1 items-center gap-x-6">
              <a href="/today" className="flex min-h-14 items-center" aria-label="Waggle, Today">
                <Brand />
              </a>
              <div className="hidden min-w-0 flex-1 md:block">
                <TopNav inboxCount={0} />
              </div>
            </div>
          ) : (
            <span className="flex min-h-14 items-center gap-3">
              <Brand />
              <span className="text-ink-2 hidden text-[15px] font-medium whitespace-nowrap sm:inline">
                Your plan
              </span>
            </span>
          )}
          <div className="ml-auto flex min-h-14 min-w-0 items-center gap-2">
            <OrgMenu orgs={orgs} currentId={pre.orgId} />
            <form action={signOut}>
              <button
                type="submit"
                aria-label="Sign out"
                title="Sign out"
                className="text-ink-2 hover:bg-subtle hover:text-ink inline-flex size-10 items-center justify-center rounded-md transition-colors duration-150"
              >
                <LogOut strokeWidth={1.5} className="size-[18px]" aria-hidden />
              </button>
            </form>
          </div>
        </div>
        {tour && (
          <div data-precard-nav>
            <BottomTabs inboxCount={0} />
          </div>
        )}
      </header>
      <PreCardPage pre={pre} signOut={signOut} aside={<PendingInvites invites={invites} />} />
      <TimeZoneCookie />
      {/* Not over the tour's card on a phone. */}
      {!tour && <Feedback orgId={pre.orgId} tenantId={null} />}
    </>
  );
}
