import Link from "next/link";
import { cache } from "react";
import { BottomTabs } from "@/components/app/bottom-tabs";
import { ShellBottomTabs, SideNav } from "@/components/app/shell-nav";
import { Brand } from "@/components/app/brand";
import { SidebarFeedback } from "@/features/feedback";
import { TopNav } from "@/components/app/top-nav";
import { can, listMyOrgs } from "@/features/orgs";
import { firstStaffPage, staffAccess } from "@/features/staff";
import { createServerSupabase, getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { signOut } from "./actions";
import { BusinessMenu } from "./business-menu";
import { listBrands } from "./brands";
import { getCurrentTenant } from "./current-tenant";

/**
 * The top bar (docs/design.md §4): wordmark, the tabs, then the bell and the account button with
 * the open business's initials and name, whose menu also switches business and organization
 * (the redesign's header; the separate switcher by the wordmark is gone). On phones the tabs move
 * to the bottom bar. `needsYouStatuses` is the inbox's For you list, for each brand's count.
 */
/** The Inbox count (people, not messages), once per request: the header and the sidebar share it. */
const inboxCount = cache(async (tenantId: string, statuses: string): Promise<number> => {
  const supabase = await createServerSupabase();
  const { data } = await supabase.rpc("inbox_conversation_count", {
    p_tenant_id: tenantId,
    p_statuses: statuses.split(","),
  });
  return data ?? 0;
});

export async function AppHeader({
  bell,
  plan,
  planMenu,
  needsYouStatuses,
  shell = false,
  automationsOn,
}: {
  bell?: React.ReactNode;
  /** Your plan chip, left of the account button (approved 18 Nov). */
  plan?: React.ReactNode;
  /** Your plan on top of the account menu. */
  planMenu?: React.ReactNode;
  needsYouStatuses: readonly string[];
  /**
   * Combined onboarding, part 4 (QUIET_PATH_ENABLED): Walter's header. Phone: wordmark, the plan
   * chip, the avatar, and the five tabs at the bottom. Computer: the tabs and the wordmark are in
   * the sidebar (AppSidebar), so the bar keeps the bell and the avatar.
   */
  shell?: boolean;
  /** Automations' own page (11 Dec): its count for the phone's menu row, read when it opens. */
  automationsOn?: () => Promise<number | null>;
}) {
  const [tenant, user, brands, orgs] = await Promise.all([
    getCurrentTenant(),
    getCurrentUser(),
    listBrands(needsYouStatuses),
    listMyOrgs(),
  ]);
  const staff = await staffAccess(getServiceClient(), user.id);
  const fullName =
    typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name.trim() : "";
  // Inbox by sender (26 Nov): the Inbox count is people (rows), not messages, as on the page.
  const count = await inboxCount(tenant.id, needsYouStatuses.join(","));
  const menu = (
    <BusinessMenu
      planRow={planMenu}
      signedInAs={fullName || user.email || ""}
      orgs={orgs}
      brands={brands}
      currentId={tenant.id}
      currentOrgId={tenant.organizationId}
      canAddBrand={orgs.some((o) => o.id === tenant.organizationId && can(o.role, "brands.add"))}
      staffHref={firstStaffPage(staff.permissions)}
      signOut={signOut}
      contactsHref={shell ? "/contacts" : undefined}
      automations={shell ? { href: "/automations", countOn: automationsOn } : undefined}
    />
  );

  if (shell) {
    return (
      // Option B (owner, 8 Dec): no bar on a computer, just the bell and the account menu at the
      // top right of the page; phones keep the small header and the bottom tabs.
      <header className="border-line bg-surface sticky top-0 z-40 border-b md:static md:border-b-0 md:bg-transparent">
        <div className="flex items-center gap-x-3 px-4 md:px-8">
          <Link
            href="/today"
            className="flex min-h-14 items-center gap-2 md:hidden"
            aria-label="Waggle, Today"
          >
            <Brand />
          </Link>
          <div className="ml-auto flex min-h-14 items-center gap-2 md:min-h-16">
            {bell}
            {/* The chip sits at the bottom of the sidebar on a computer (Walter's D1). */}
            <span className="md:hidden">{plan}</span>
            {menu}
          </div>
        </div>
        <ShellBottomTabs inboxCount={count} />
      </header>
    );
  }

  return (
    <header className="border-line bg-surface sticky top-0 z-40 border-b">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-3 px-4 md:flex-nowrap md:gap-x-6 md:px-8">
        <Link href="/today" className="flex min-h-14 items-center gap-2" aria-label="Waggle, Today">
          <Brand />
        </Link>
        <div className="hidden min-w-0 flex-1 md:block">
          <TopNav inboxCount={count} />
        </div>
        <div className="ml-auto flex min-h-14 items-center gap-1.5 md:gap-2">
          {bell}
          {plan}
          {menu}
        </div>
      </div>
      <BottomTabs inboxCount={count} />
    </header>
  );
}

/**
 * Combined onboarding, part 4 (decision 8; Walter's D1): on a computer, a sidebar instead of the
 * tabs: the wordmark, the six tabs, and the plan chip at the bottom.
 */
export async function AppSidebar({
  plan,
  promo,
  needsYouStatuses,
}: {
  plan?: React.ReactNode;
  /** Option B: the running offer as a black pill (PromoBar variant "pill"). */
  promo?: React.ReactNode;
  needsYouStatuses: readonly string[];
}) {
  const tenant = await getCurrentTenant();
  const count = await inboxCount(tenant.id, needsYouStatuses.join(","));
  return (
    <aside className="border-line bg-surface sticky top-0 hidden h-dvh w-[232px] shrink-0 flex-col gap-4 border-r px-3 py-3 md:flex">
      <Link href="/today" className="flex min-h-11 items-center px-3" aria-label="Waggle, Today">
        <Brand />
      </Link>
      <SideNav inboxCount={count} />
      {/* Option B (owner, 8 Dec), Larpr-style: the offer, Send feedback, then the plan at the foot. */}
      <div className="mt-auto flex flex-col gap-2 px-1 pb-1">
        <div className="empty:hidden">{promo}</div>
        <div className="pt-3">
          <SidebarFeedback />
        </div>
        <div className="empty:hidden">{plan}</div>
      </div>
    </aside>
  );
}
