import { LogOut } from "lucide-react";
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
import { Feedback } from "@/features/feedback";
import { can, listMyOrgs, loadPendingInvites, OrgMenu, PendingInvites } from "@/features/orgs";
import { ConfirmEmailQuietLine, getOpenOrg, signOut } from "@/features/tenants";
import { PATH_HEADER } from "@/lib/routes";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";

async function Switcher() {
  const [orgs, open] = await Promise.all([listMyOrgs(), getOpenOrg()]);
  return <OrgMenu orgs={orgs} currentId={open?.id ?? null} />;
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

/** The quiet confirm line, except on What's waiting (/catch-up), which shows the full one. */
async function SetupConfirmLine() {
  const h = await headers();
  if ((h.get(PATH_HEADER) ?? "").startsWith("/catch-up")) return null;
  return <ConfirmEmailQuietLine />;
}

async function SetupFeedback() {
  const open = await getOpenOrg();
  return <Feedback orgId={open?.id ?? null} tenantId={null} />;
}

// Pages with no brand open (T54, design v3 "Organizations", OrgSignup): the wordmark, the
// organization switcher and sign out. No brand nav: there's no brand yet.
export default function SetupLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="bg-page flex min-h-dvh flex-col">
      {/* No promotion bar on /welcome and setup (approved 1 Dec); it shows in the app. */}
      <header className="border-line bg-surface border-b">
        <div className="mx-auto flex min-h-14 max-w-[1240px] items-center gap-4 px-4 md:px-8">
          <Link href="/connect" className="flex min-h-14 items-center" aria-label="Waggle">
            <Brand />
          </Link>
          <Suspense fallback={<div className="skeleton h-10 w-48 rounded-md" />}>
            <Switcher />
          </Suspense>
          <form action={signOut} className="ml-auto">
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
      </header>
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
