import { LogOut } from "lucide-react";
import { Brand } from "@/components/app/brand";
import { TimeZoneCookie } from "@/components/app/time-zone-cookie";
import { PreCardPage, type PreCard } from "@/features/billing";
import { Feedback } from "@/features/feedback";
import { listMyOrgs, loadPendingInvites, OrgMenu, PendingInvites } from "@/features/orgs";
import { signOut } from "@/features/tenants";
import { getCurrentUser } from "@/lib/supabase/server";

/**
 * The app before the card (/plan only, decided 1 Dec): a card-first Owner without a free month has
 * no brand yet, so the usual header (which needs one) is replaced by this simple one: the
 * wordmark and "Your plan", organizations and Sign out on the right, Feedback. No tabs, no
 * promotion bar, no plan pop-ups, nothing that reads a brand.
 */
export async function PreCardShell({ pre }: { pre: PreCard }) {
  const [user, orgs] = await Promise.all([getCurrentUser(), listMyOrgs()]);
  const invites = await loadPendingInvites(user.id);
  return (
    <>
      <header className="border-line bg-surface sticky top-0 z-40 border-b">
        <div className="mx-auto flex max-w-[1240px] items-center gap-x-3 px-4 md:gap-x-6 md:px-8">
          <span className="flex min-h-14 items-center gap-3">
            <Brand />
            <span className="text-ink-2 hidden text-[15px] font-medium whitespace-nowrap sm:inline">
              Your plan
            </span>
          </span>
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
      </header>
      <PreCardPage pre={pre} signOut={signOut} aside={<PendingInvites invites={invites} />} />
      <TimeZoneCookie />
      <Feedback orgId={pre.orgId} tenantId={null} />
    </>
  );
}
