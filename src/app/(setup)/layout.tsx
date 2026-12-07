import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Brand } from "@/components/app/brand";
import { requirePhone } from "@/features/account";
import { isStaffAdmin } from "@/features/staff";
import { ConnectTrace, connectAccount } from "@/features/accounts";
import { updateAutonomyMode, writeRepliesAfterUpgrade } from "@/features/approvals";
import { AccessGate, BillingHost } from "@/features/billing";
import { touchActivity } from "@/features/crm";
import { Feedback, HelpButton } from "@/features/feedback";
import { headerExit, showsOrgSwitcher } from "@/features/setup";
import { can, listMyOrgs, loadPendingInvites, OrgMenu, PendingInvites } from "@/features/orgs";
import { ConfirmEmailQuietLine, getOpenOrg, signOut } from "@/features/tenants";
import { PATH_HEADER } from "@/lib/routes";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";

/** Only with two or more organizations (owner, 7 Dec): nothing to switch to otherwise. */
async function Switcher() {
  const [orgs, open] = await Promise.all([listMyOrgs(), getOpenOrg()]);
  if (!showsOrgSwitcher(orgs.length)) return null;
  return <OrgMenu orgs={orgs} currentId={open?.id ?? null} />;
}

const HEADER_LINK =
  "text-ink-2 hover:text-ink inline-flex min-h-11 shrink-0 cursor-pointer items-center px-2 text-sm font-medium no-underline";

/**
 * Walter's onboarding header (owner, 7 Dec): "waggle." on the left, "Need help?" and one way out on
 * the right, all 44px targets; the organization switcher only with two or more organizations. No
 * sign-out icon: Sign out is in the app's account menu, and on Connect (where /today would bounce
 * back) a small "Sign out" link is the way out instead of Finish later. Fits 390px.
 */
async function SetupHeader() {
  const h = await headers();
  const exit = headerExit(h.get(PATH_HEADER) ?? "");
  return (
    <header className="border-line bg-surface border-b">
      <div className="mx-auto flex min-h-14 max-w-[1240px] items-center gap-2 px-4 sm:gap-4 md:px-8">
        <Link href="/connect" className="flex min-h-14 shrink-0 items-center" aria-label="Waggle">
          <Brand />
        </Link>
        <Suspense fallback={null}>
          <Switcher />
        </Suspense>
        <div className="-mr-2 ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
          <HelpButton className={HEADER_LINK}>Need help?</HelpButton>
          {exit === "finish-later" && (
            <Link href="/today" className={HEADER_LINK}>
              Finish later
            </Link>
          )}
          {exit === "sign-out" && (
            <form action={signOut}>
              <button type="submit" className={HEADER_LINK}>
                Sign out
              </button>
            </form>
          )}
        </div>
      </div>
    </header>
  );
}

/** The plan pop-ups over setup: any link to `?upgrade=<reason>` opens the offer (20 Nov). */
async function SetupOffers() {
  const open = await getOpenOrg();
  if (!open) return null;
  return (
    <BillingHost
      orgId={open.id}
      isOwner={can(open.role, "billing.view")}
      canInvite={can(open.role, "team.manage")}
      connect={connectAccount}
      workerBee={updateAutonomyMode}
      writeReplies={writeRepliesAfterUpgrade}
      showBanner={false}
    />
  );
}

/**
 * No Free plan for new sign-ups (approved 30 Nov): an organization without a free month or a plan
 * can't use setup's pages (card before setup). Its Owner goes to /plan's free-month offer (1 Dec);
 * teammates see the locked card, invites above it.
 */
async function SetupGate({ children }: { children: React.ReactNode }) {
  const [open, h, user, admin] = await Promise.all([
    getOpenOrg(),
    headers(),
    getCurrentUser(),
    isStaffAdmin(),
  ]);
  // Waggle's admins skip the phone step and the no-plan gate (hotfix 4 Dec).
  if (admin) return children;
  // New sign-ups give a mobile number first (approved 2 Dec; Google sign-ups on /phone).
  const phoneFirst = await requirePhone({
    userId: user.id,
    createdAt: user.created_at,
    path: h.get(PATH_HEADER) ?? "/connect",
  });
  if (phoneFirst) redirect(phoneFirst);
  // CRM "last active" (Walter, 2 Dec): Free Owners live on setup's pages (What's waiting, the
  // chat, the plan picker) and never open the dashboard, so a visit here counts too, or they'd get
  // the inactive emails while using Waggle. Never blocks the page.
  await touchActivity(getServiceClient(), user.id).catch(() => undefined);
  if (!open) return children;
  const invites = await loadPendingInvites(user.id);
  return (
    <AccessGate
      orgId={open.id}
      isOwner={can(open.role, "billing.view")}
      path={h.get(PATH_HEADER) ?? "/connect"}
      signOut={signOut}
      aside={<PendingInvites invites={invites} />}
    >
      {children}
    </AccessGate>
  );
}

/**
 * The quiet confirm line, except on What's waiting (/catch-up), which shows the full one, and on
 * Connect (owner, 7 Dec): connecting the first account is the one job there, nothing else asks.
 */
async function SetupConfirmLine() {
  const h = await headers();
  const path = (h.get(PATH_HEADER) ?? "").split("?")[0];
  if (path.startsWith("/catch-up") || path === "/connect") return null;
  return <ConfirmEmailQuietLine />;
}

/** On Connect, no floating Feedback button on a phone (HIG pass, 7 Dec): the header has Need help?. */
async function SetupFeedback() {
  const [open, h] = await Promise.all([getOpenOrg(), headers()]);
  const path = (h.get(PATH_HEADER) ?? "").split("?")[0];
  return <Feedback orgId={open?.id ?? null} tenantId={null} hideOnPhone={path === "/connect"} />;
}

// Pages with no brand open (T54, design v3 "Organizations", OrgSignup): Walter's onboarding header
// (SetupHeader). No brand nav: there's no brand yet.
export default function SetupLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="bg-page flex min-h-dvh flex-col">
      {/* No promotion bar on /welcome and setup (approved 1 Dec); it shows in the app. */}
      <Suspense fallback={<div className="border-line bg-surface min-h-14 border-b" />}>
        <SetupHeader />
      </Suspense>
      {/* Confirm later's full line shows in the app, once setup is done (21 Nov): during
          onboarding "Wrong email?" led to Settings, which sends you back to setup. Onboarding
          fix 1 (4 Dec): here, a quiet line with Send again only (What's waiting has the full one). */}
      <Suspense fallback={null}>
        <SetupConfirmLine />
      </Suspense>
      <Suspense fallback={null}>
        <SetupGate>{children}</SetupGate>
      </Suspense>
      {/* Fix 1 (24 Nov): a connect that came back here is recorded (renders nothing). */}
      <Suspense fallback={null}>
        <ConnectTrace />
      </Suspense>
      <Suspense fallback={null}>
        <SetupOffers />
      </Suspense>
      <Suspense fallback={null}>
        <SetupFeedback />
      </Suspense>
    </div>
  );
}
