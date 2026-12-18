import { TimeZoneCookie } from "@/components/app/time-zone-cookie";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import {
  AccountBanner,
  ConnectComeBack,
  ConnectResult,
  ConnectTrace,
  connectAccount,
  FirstConnectTag,
} from "@/features/accounts";

import { requirePhone } from "@/features/account";
import { isStaffAdmin } from "@/features/staff";
import { Bell } from "@/features/alerts";
import { automationsOnAction } from "@/features/automations";

import {
  FirstReplyTag,
  NEEDS_OWNER,
  updateAutonomyMode,
  writeRepliesAfterUpgrade,
} from "@/features/approvals";

import {
  AccessGate,
  BillingHost,
  PlanChip,
  PlanMenuRow,
  orgOnFree,
  preCardFor,
  PromoBar,
} from "@/features/billing";
import { freeGate } from "@/features/setup";

import { touchActivity } from "@/features/crm";

import { Feedback } from "@/features/feedback";

import { can, listMyOrgs } from "@/features/orgs";

import {
  AppHeader,
  AppSidebar,
  ConfirmEmailLine,
  getCurrentTenant,
  getOpenOrg,
  openBrandOrgId,
  signOut,
} from "@/features/tenants";

import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { onboardingGate } from "@/lib/setup/onboarding";
import { PATH_HEADER } from "@/lib/routes";
import { getServiceClient } from "@/lib/supabase/service";
import { getCurrentUser } from "@/lib/supabase/server";
import { PreCardShell } from "./pre-card-shell";

/** The top bar with Your plan beside the account button (approved 18 Nov). */

async function Header({ shell = false }: { shell?: boolean }) {
  const [tenant, orgs] = await Promise.all([getCurrentTenant(), listMyOrgs()]);

  const org = orgs.find((o) => o.id === tenant.organizationId);

  // CRM "last active" (inactive / app_active emails): never blocks the page.

  await touchActivity(getServiceClient(), tenant.userId).catch(() => undefined);

  const viewer = { orgId: tenant.organizationId, isOwner: !!org && can(org.role, "billing.view") };

  return (
    <AppHeader
      bell={<Bell />}

      plan={<PlanChip {...viewer} look={shell ? "header" : undefined} />}

      planMenu={<PlanMenuRow {...viewer} />}

      needsYouStatuses={NEEDS_OWNER}
      shell={shell}
      automationsOn={automationsOnAction}
    />
  );
}

/** Combined onboarding, part 4 (Walter's D1): the desktop sidebar with the plan chip at its foot. */
async function Sidebar() {
  const [tenant, orgs] = await Promise.all([getCurrentTenant(), listMyOrgs()]);
  const org = orgs.find((o) => o.id === tenant.organizationId);
  const viewer = { orgId: tenant.organizationId, isOwner: !!org && can(org.role, "billing.view") };
  return (
    <AppSidebar
      plan={<PlanChip {...viewer} look="card" name={tenant.name} />}
      // Option B (owner, 8 Dec): the offer lives in the sidebar on a computer, not across the top.
      promo={<PromoBar orgId={tenant.organizationId} isOwner={viewer.isOwner} variant="pill" />}
      needsYouStatuses={NEEDS_OWNER}
    />
  );
}

/**
 * The ads' ConnectAccount event, once, after the organization's first connect (19 Nov), and
 * FirstReplyApproved after its first approved reply (20 Nov).
 */
async function ConnectTag() {
  const [tenant, orgs] = await Promise.all([getCurrentTenant(), listMyOrgs()]);
  const org = orgs.find((o) => o.id === tenant.organizationId);
  const isOwner = org?.role === "owner";
  return (
    <>
      <FirstConnectTag orgId={tenant.organizationId} isOwner={isOwner} />
      {/* FirstReplyApproved (20 Nov): once, on the page after the first approved reply. */}
      <FirstReplyTag orgId={tenant.organizationId} isOwner={isOwner} />
    </>
  );
}

/**
 * The plan banner on every page (Try Solo free on Free, or out of replies) and the plan pop-ups:
 * `?upgrade=<reason>` on any page, `/inbox?welcome=1` after setup (Walter's flow, 20 Nov).
 */
async function PlanBanner() {
  const [tenant, orgs] = await Promise.all([getCurrentTenant(), listMyOrgs()]);
  const org = orgs.find((o) => o.id === tenant.organizationId);
  return (
    <BillingHost
      orgId={tenant.organizationId}
      isOwner={!!org && can(org.role, "billing.view")}
      canInvite={!!org && can(org.role, "team.manage")}
      tenantId={tenant.id}
      needsYouStatuses={NEEDS_OWNER}
      connect={connectAccount}
      workerBee={updateAutonomyMode}
      writeReplies={writeRepliesAfterUpgrade}
    />
  );
}

/** The moving promotion bar above the navbar (approved 24 Nov); who sees it is per promotion. */
async function TopPromo() {
  const [tenant, orgs] = await Promise.all([getCurrentTenant(), listMyOrgs()]);
  const org = orgs.find((o) => o.id === tenant.organizationId);
  return (
    <PromoBar orgId={tenant.organizationId} isOwner={!!org && can(org.role, "billing.view")} />
  );
}

/**
 * No Free plan for new sign-ups (approved 30 Nov): an organization without a free month or a plan
 * sees the locked screen instead of the page (Staff pages stay open).
 */
async function DashboardGate({ children }: { children: React.ReactNode }) {
  const [tenant, orgs, h, admin] = await Promise.all([
    getCurrentTenant(),
    listMyOrgs(),
    headers(),
    isStaffAdmin(),
  ]);
  // Waggle's admins are never locked out for their own organization's plan (hotfix 4 Dec).
  if (admin) return children;
  const org = orgs.find((o) => o.id === tenant.organizationId);
  return (
    <AccessGate
      orgId={tenant.organizationId}
      isOwner={!!org && can(org.role, "billing.view")}
      path={h.get(PATH_HEADER) ?? "/"}
      signOut={signOut}
    >
      {children}
    </AccessGate>
  );
}

async function DashboardFeedback() {
  const tenant = await getCurrentTenant();

  // App HIG pass option B (owner, 8 Dec): with the new shell, no floating Feedback button; the
  // sidebar's "Send feedback" and the account menu's "Feedback" open the panel.
  return (
    <Feedback orgId={tenant.organizationId} tenantId={tenant.id} hideButton={quietPathEnabled()} />
  );
}

// App shell (docs/design.md §8): the top bar, then content centered up to ~1240px with 32px

// gutters (16 on phones). Each page sets its own width inside.

/**
 * Before the card (/plan only, decided 1 Dec): a card-first Owner without a free month has no
 * brand yet, so /plan (the free-month offer) shows in its own simple frame (PreCardShell) and
 * every other page redirects there. Everyone else gets the app as before. The organization is the
 * open brand's, else the open organization (as setup's pages pick it).
 * The phone app's copy of these gates: src/features/mobile/current.ts. Change both.
 */
async function PreCardSwitch({ children }: { children: React.ReactNode }) {
  // Waggle's admins skip the phone step, the card page and "What's waiting" (hotfix 4 Dec). Not
  // the no-business redirect (staging QA, 10 Dec): without it an app page crashes for them too;
  // Staff pages stay open.
  if (await isStaffAdmin()) {
    const path = (await headers()).get(PATH_HEADER) ?? "/";
    if (path === "/admin" || path.startsWith("/admin/")) return children;
    return noBusinessFirst(await openBrandOrgId(), children);
  }
  const [brandOrg, openOrg, orgs, h] = await Promise.all([
    openBrandOrgId(),
    getOpenOrg(),
    listMyOrgs(),
    headers(),
  ]);
  // New sign-ups give a mobile number first (approved 2 Dec; Google sign-ups on /phone).
  const me = await getCurrentUser();
  const phoneFirst = await requirePhone({
    userId: me.id,
    createdAt: me.created_at,
    path: h.get(PATH_HEADER) ?? "/",
  });
  if (phoneFirst) redirect(phoneFirst);
  // Onboarding gate (owner, 7 Dec; 10 Dec): mid-onboarding, an app page sends the owner back to
  // setup until Finish later, Go to my home or the first win.
  if (brandOrg && quietPathEnabled()) await onboardingFirst(h);
  const orgId = brandOrg ?? openOrg?.id ?? null;
  const role = orgs.find((o) => o.id === orgId)?.role;
  if (!orgId || !role) return noBusinessFirst(brandOrg, children);
  const pre = await preCardFor({
    orgId,
    isOwner: can(role, "billing.view"),
    path: h.get(PATH_HEADER) ?? "/",
  });
  if (!pre || pre === "open") {
    if (!brandOrg) return noBusinessFirst(brandOrg, children);
    await missedFirst({
      orgId,
      isOwner: can(role, "billing.view"),
      path: h.get(PATH_HEADER) ?? "/",
    });
    return children;
  }
  if (pre.route.kind === "redirect") redirect(pre.route.to);
  return <PreCardShell pre={pre} />;
}

/**
 * An organization with no business yet (made at sign-up; its first business comes with the first
 * connect), onboarding audit 10 Dec: every app page needs a business, so Connect opens now, before
 * the shell renders. Before this, each part of the shell (sidebar, header, banners, the page)
 * found no business on its own, inside its Suspense boundary after the page had started
 * streaming, and on staging that crashed the whole page ("Something went wrong") instead of
 * redirecting: a Google sign-up landed on /settings with no business yet.
 */
async function noBusinessFirst(brandOrg: string | null, children: React.ReactNode) {
  // getCurrentTenant redirects (Connect, or "this brand was closed") when there's no business.
  if (!brandOrg) await getCurrentTenant();
  return children;
}

async function onboardingFirst(h: Headers) {
  const tenant = await getCurrentTenant();
  // Only the owner is held (a teammate's "Go to Today" never loops; staging QA, 10 Dec: admins
  // too, whose Finish later would end the owner's onboarding).
  if (tenant.role !== "owner") return;
  const { data: t } = await getServiceClient()
    .from("tenants")
    .select("onboarding_done_at")
    .eq("id", tenant.id)
    .maybeSingle();
  // Only the 3 ways out end onboarding (owner, 10 Dec): an app page opened any other way, a link
  // from setup included, goes back to setup and marks nothing.
  const gate = onboardingGate({
    enabled: true,
    done: !t || !!t.onboarding_done_at,
    path: h.get(PATH_HEADER) ?? "/",
  });
  if (gate.kind === "resume") redirect(gate.to);
}

/**
 * No dashboard for Free (board "The Free flow, screen by screen", 12, approved 2 Dec): a Free
 * Owner's app pages open "What's waiting" instead, every time (Your plan opens the plan picker;
 * Settings → Account stays). "What's waiting" itself sends them on to Connect or setup's results
 * when those aren't done yet.
 */
async function missedFirst(input: { orgId: string; isOwner: boolean; path: string }) {
  if (!input.isOwner) return;
  // Combined onboarding, part 4 (decision 2): with QUIET_PATH_ENABLED, Free owners get the app
  // with its tabs (Today is Walter's Free home); only Your plan opens the plan picker.
  const to = freeGate(input.path, { freeApp: quietPathEnabled() });
  if (!to) return;
  const onFree = await orgOnFree(getServiceClient(), input.orgId).catch(() => false);
  if (onFree) redirect(to);
}

export default function DashboardLayout({ children }: LayoutProps<"/">) {
  return (
    // Only a shown fit-screen page counts: Next 16 keeps the last pages in the document, hidden
    // by React's Activity with an inline display: none, and a hidden Inbox must not lock Settings
    // to one screen (the sidebar then scrolled away, 14 Dec). See preserving-ui-state.md.
    <div className="flex min-h-dvh flex-col pb-16 md:pb-0 lg:has-[[data-fit-screen]:not([style*=display])]:h-dvh">
      <Suspense fallback={<div className="border-line h-14 border-b" />}>
        <PreCardSwitch>
          {quietPathEnabled() ? (
            <WalterShell>{children}</WalterShell>
          ) : (
            <AppShell>{children}</AppShell>
          )}
        </PreCardSwitch>
      </Suspense>
    </div>
  );
}

/**
 * Combined onboarding, part 4 (decision 8, approved 5 Dec; QUIET_PATH_ENABLED): Walter's shell.
 * A computer: the sidebar (wordmark, six tabs, the plan chip at the bottom) and, beside it, the
 * bars across the top of the content (his D1). A phone: his header (wordmark, the plan chip, the
 * avatar) and five tabs at the bottom, Settings under the avatar. The content is the same.
 */
function WalterShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <Suspense
        fallback={<div className="border-line hidden w-[232px] shrink-0 border-r md:block" />}
      >
        <Sidebar />
      </Suspense>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <ShellParts header={<Header shell />} promoPhoneOnly>
          {children}
        </ShellParts>
      </div>
    </div>
  );
}

function AppShell({ children }: { children: React.ReactNode }) {
  return <ShellParts header={<Header />}>{children}</ShellParts>;
}

function ShellParts({
  children,
  header,
  promoPhoneOnly = false,
}: {
  children: React.ReactNode;
  header: React.ReactNode;
  /** Option B: on a computer the offer is in the sidebar, so the strip shows on phones only. */
  promoPhoneOnly?: boolean;
}) {
  return (
    // Phones: room under the content for the bottom tabs.

    // A page marked data-fit-screen (the Inbox) fills exactly the screen on desktop and never

    // scrolls; its own areas scroll instead.

    <>
      <Suspense fallback={null}>
        <div className={promoPhoneOnly ? "md:hidden" : undefined}>
          <TopPromo />
        </div>
      </Suspense>

      <Suspense fallback={<div className="border-line h-14 border-b" />}>{header}</Suspense>

      <Suspense fallback={null}>
        <div className="mx-auto w-full max-w-[1240px] px-4 pt-4 empty:hidden md:px-8 md:pt-6">
          <AccountBanner />
        </div>
      </Suspense>

      <Suspense fallback={null}>
        <div className="mx-auto w-full max-w-[1240px] px-4 pt-4 empty:hidden md:px-8 md:pt-6">
          <PlanBanner />
        </div>
      </Suspense>

      {/* Confirm later (hotfix 21 Nov): until the email is confirmed. */}
      <Suspense fallback={null}>
        <ConfirmEmailLine className="mx-auto w-full max-w-[1240px] px-4 pt-4 md:px-8 md:pt-6" />
      </Suspense>

      {/* What happened to a connect started on this page, said here (20 Nov). */}
      <Suspense fallback={null}>
        <div className="mx-auto w-full max-w-[1240px] px-4 pt-4 empty:hidden md:px-8 md:pt-6">
          <ConnectResult />
          <ConnectTrace />
        </div>
      </Suspense>
      {/* 8 Dec: a connect's details at the tap, and coming back without finishing. */}
      <Suspense fallback={null}>
        <ConnectComeBack />
      </Suspense>

      <Suspense fallback={null}>
        <DashboardGate>{children}</DashboardGate>
      </Suspense>

      <TimeZoneCookie />

      <Suspense fallback={null}>
        <DashboardFeedback />
      </Suspense>

      <Suspense fallback={null}>
        <ConnectTag />
      </Suspense>
    </>
  );
}
