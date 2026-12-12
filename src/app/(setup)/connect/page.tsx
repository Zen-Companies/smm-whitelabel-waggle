import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SetupLoading } from "@/components/app/setup-loading";
import { buttonVariants } from "@/components/ui/button";
import {
  ConversionTag,
  conversionEventId,
  isNewRegistration,
  matchKeys,
  SiteAnalytics,
} from "@/features/ad-tracking";
import { can, initialsOf, isOrgRole, respondToInvite, ROLE_LABEL } from "@/features/orgs";
import { cookies, headers } from "next/headers";
import { leaveSteps, parseHandoffPlatform, switchedLine } from "@/features/auth";
import { platformLabel } from "@/lib/social/platforms";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import {
  connectBanner,
  isFinishPlatform,
  loadUnfinishedConnect,
  reconcileOpenConnect,
  type UnfinishedConnect,
} from "@/features/accounts";
import {
  freeAccountsFull,
  orgOnFree,
  SignupCheckout,
  TrialConversionTag,
} from "@/features/billing";
import { loadPlatformStatuses, statusOf } from "@/features/platforms";
import {
  asksBusinessName,
  BusinessNameFirst,
  connectProblem,
  deviceOf,
  FounderHelloCard,
  FOUNDER_HELLO_COOKIE,
  FreeMonthStarted,
  isInAppBrowser,
  setUpWithAiAnyway,
  showsFounderHello,
  WelcomeConnect,
} from "@/features/setup";
import { AddBrandForm, getCurrentTenant, getOpenOrg } from "@/features/tenants";
import { parseStartParam, startCheckoutPath } from "@/lib/checkout-link";
import { createServerSupabase, getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";

export const metadata = { title: "Welcome" };

function firstName(meta: Record<string, unknown> | undefined, email: string | undefined): string {
  const full = typeof meta?.full_name === "string" ? meta.full_name.trim() : "";
  return full.split(/\s+/)[0] || email?.split("@")[0] || "there";
}

/** Open invites to this login's email, with who sent them (T56, design OrgSignup). */
async function loadInvites(userId: string) {
  const db = getServiceClient();
  const { data } = await db.rpc("invites_for_user", { p_user: userId });
  return Promise.all(
    (data ?? []).map(async (i) => {
      const inviter = i.invited_by
        ? (await db.auth.admin.getUserById(i.invited_by)).data.user
        : null;
      const full = inviter?.user_metadata?.full_name;
      return {
        id: i.invite_id,
        orgName: i.organization_name,
        role: isOrgRole(i.role) ? ROLE_LABEL[i.role] : "Member",
        scope: i.all_brands ? "all brands" : `only ${i.brand_names.join(", ")}`,
        inviter:
          typeof full === "string" && full.trim() ? full.trim() : (inviter?.email ?? "Someone"),
      };
    }),
  );
}

type Invite = Awaited<ReturnType<typeof loadInvites>>[number];

/** Invites to this login's email, on top of /welcome in both versions. */
function InviteList({ invites, email }: { invites: Invite[]; email: string | undefined }) {
  if (invites.length === 0) return null;
  return (
    <section
      aria-labelledby="invites-heading"
      className="border-honey bg-honey-tint/60 flex flex-col gap-3 rounded-xl border p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="invites-heading" className="text-base font-semibold">
          {invites.length === 1 ? "An invite is" : `${invites.length} invites are`} waiting for you
        </h2>
        <span className="text-honey-text text-xs">Sent to {email}</span>
      </div>
      {invites.map((i) => (
        <div
          key={i.id}
          className="border-line bg-surface flex flex-wrap items-center gap-3 rounded-lg border p-3"
        >
          <span
            aria-hidden
            className="bg-honey-tint text-honey-text inline-flex size-9 shrink-0 items-center justify-center rounded-md text-xs font-bold"
          >
            {initialsOf(i.orgName)}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <b className="font-semibold">{i.orgName}</b>
            <span className="text-ink-2 text-sm">
              {i.inviter} invited you as {i.role} · {i.scope}
            </span>
          </span>
          <form action={respondToInvite} className="flex gap-2">
            <input type="hidden" name="inviteId" value={i.id} />
            <button
              type="submit"
              name="intent"
              value="join"
              className={buttonVariants({ variant: "primary" })}
            >
              Join
            </button>
            <button
              type="submit"
              name="intent"
              value="decline"
              className={buttonVariants({ variant: "secondary" })}
            >
              Decline
            </button>
          </form>
        </div>
      ))}
    </section>
  );
}

async function Content({
  beta,
  params,
}: {
  beta: boolean;
  params: Record<string, string | string[] | undefined>;
}) {
  const [user, org] = await Promise.all([getCurrentUser(), getOpenOrg()]);
  if (!org) redirect("/login");
  const supabase = await createServerSupabase();
  const { count } = await supabase
    .from("tenants")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", org.id);
  const hasBrand = (count ?? 0) > 0;
  const db = getServiceClient();
  // Sign-up from the site's plan card (25 Nov) lands here with ?start=solo (or team). Someone who
  // already has a business (an existing login through Google's sign-up) goes to Your plan's
  // checkout link instead, which knows who may start a plan.
  const start = parseStartParam(params.start);
  if (hasBrand && start) redirect(startCheckoutPath(start));

  // Setup step 1 (Walter's flow, 20 Nov): Connect. A business that already has an account goes
  // on to setup (or Today once setup is finished); one that can't connect goes to Today.
  let connected: string[] = [];
  // "Didn't finish?" (26 Nov): a connect that left for the sign-in and never came back.
  let unfinished: UnfinishedConnect | null = null;
  if (hasBrand) {
    const tenant = await getCurrentTenant();
    if (!can(tenant.role, "accounts.manage")) redirect("/today");
    // Finished somewhere else (9 Dec): a try still open may have finished in the platform's app,
    // another browser or on a computer; ask Zernio first so it shows as connected, not a retry.
    await reconcileOpenConnect(tenant.id);
    const [{ data: accounts }, { data: t }] = await Promise.all([
      db.from("social_accounts").select("platform, status").eq("tenant_id", tenant.id),
      db.from("tenants").select("setup_done_at").eq("id", tenant.id).single(),
    ]);
    connected = (accounts ?? []).filter((a) => a.status === "active").map((a) => a.platform);
    if (connected.length) redirect(t?.setup_done_at ? "/today" : "/setup");
    unfinished = await loadUnfinishedConnect(supabase, tenant.id, connected);
  }

  const mayAdd = can(org.role, "brands.add");
  // Card-first (approved 30 Nov): a business that started its free month with a card. Free mode
  // (Staff → Switches) organizations keep /welcome exactly as before.
  const cardFirst = !(await orgOnFree(db, org.id));
  const connectLater = params.later === "1";
  const invites = await loadInvites(user.id);
  const name = firstName(user.user_metadata, user.email);
  const betaBanner = beta && (
    <p role="status" className="banner">
      You&apos;re in the beta. Thanks for trying Waggle early: tell us anything with the Feedback
      button on every page.
    </p>
  );

  // "Connect later" on Free month started: the business name (setup has no account to take it
  // from), then Today. Card-first sign-ups are never asked otherwise (asksBusinessName).
  if (
    org.personal &&
    mayAdd &&
    asksBusinessName({ hasBrand, personal: org.personal, cardFirst, connectLater })
  ) {
    return <BusinessNameFirst orgId={org.id} orgName={org.name} />;
  }

  if (hasBrand || (org.personal && mayAdd)) {
    // A new owner's own signup, for the ads (17 Nov). Not someone who came to join a team.
    const keys =
      !hasBrand && invites.length === 0 && isNewRegistration(user.created_at, new Date())
        ? matchKeys(user.id, user.email)
        : null;
    const [h, jar] = await Promise.all([headers(), cookies()]);
    const banner = connectBanner(params);
    const [statuses, free] = await Promise.all([
      loadPlatformStatuses(db),
      freeAccountsFull(db, org.id),
    ]);
    const inApp = isInAppBrowser(h.get("user-agent"));
    const device = deviceOf(h.get("user-agent"));
    // Back from Stripe's success on Start my free month (card-first, 30 Nov): the celebration,
    // then Connect. Nothing connected yet (a connected business went on to setup above).
    const started = cardFirst && params.upgrade === "started" && params.checkout === "done";
    // Fix 8: arrived from the one-time sign-in link the in-app card copied.
    const switchedTo = parseHandoffPlatform(params.switched);
    const switchedText = switchedTo
      ? switchedLine(leaveSteps(device).browser, platformLabel(switchedTo))
      : null;
    // "Finish on my computer" (9 Dec): opened from the emailed link.
    const finishing = isFinishPlatform(params.finish) ? params.finish : null;
    const invitesFirst = invites.length > 0 && params.invites !== "later" && !started;
    // A hello from Jason (owner, 11 Dec): after sign-up and after Start my free month, above
    // Connect, never in its way. Hidden for good once closed or watched on this browser. Not on
    // the way out to Stripe's checkout (a plan picked on the site): it shows on the way back.
    const founderHello =
      !(start && !hasBrand) &&
      showsFounderHello({
        role: org.role,
        invitesFirst,
        hidden: jar.has(FOUNDER_HELLO_COOKIE),
      });
    return (
      <>
        {keys && (
          <ConversionTag
            event="CompleteRegistration"
            eventId={conversionEventId("CompleteRegistration", user.id)}
            em={keys.em}
            externalId={keys.externalId}
          />
        )}
        {/* Analytics' sign_up, the end of the sign-up funnel (30 Nov). */}
        <SiteAnalytics
          signUp={
            keys
              ? {
                  userId: user.id,
                  method: user.app_metadata?.provider === "google" ? "google" : "email",
                }
              : undefined
          }
        />
        {betaBanner}
        {/* A new Owner: Stripe Checkout first, then back here into setup (25 Nov). */}
        {start && !hasBrand && (
          <Suspense fallback={null}>
            <SignupCheckout
              orgId={org.id}
              personal={org.personal}
              isOwner={org.role === "owner"}
              start={start}
            />
          </Suspense>
        )}
        {founderHello && (
          <div className="mx-auto w-full max-w-[560px]">
            <FounderHelloCard />
          </div>
        )}
        {/* One purpose per screen (M1, owner, 11 Dec): team invites on their own screen before
            Connect, with Not now on to Connect. */}
        {invitesFirst ? (
          <section className="flex flex-col gap-4">
            <InviteList invites={invites} email={user.email} />
            <Link
              href="/connect?invites=later"
              className="text-ink-2 hover:text-ink inline-flex min-h-11 items-center self-center text-sm font-medium underline"
            >
              Not now
            </Link>
          </section>
        ) : started ? (
          <FreeMonthStarted
            instagram={statusOf(statuses, "instagram") === "available"}
            facebook={statusOf(statuses, "facebook") === "available"}
            inApp={inApp}
            device={device}
          />
        ) : (
          <WelcomeConnect
            cardFirst={cardFirst}
            firstName={name}
            free={free}
            hasBrand={hasBrand}
            connected={connected}
            statuses={statuses}
            all={params.all === "1"}
            before={typeof params.before === "string" ? params.before : null}
            problem={connectProblem(params, banner?.tone === "error" ? banner.text : null)}
            inApp={inApp}
            device={device}
            unfinished={unfinished}
            invites={null}
            email={user.email}
            switched={switchedText}
            finishing={finishing}
          />
        )}
        {/* Set up with your AI (approved 30 Nov): skipped or failed connecting, the choice still
            shows; the AI does the basics and gets the real questions once an account connects.
            Not on Walter's combined onboarding (QUIET_PATH_ENABLED), whose order stays as it is:
            there the way in is Teach Waggle, Business info. */}
        {!started && !invitesFirst && !quietPathEnabled() && (
          <form action={setUpWithAiAnyway} className="text-ink-2 text-[13.5px]">
            Can&apos;t connect right now?{" "}
            <button type="submit" className="link-inline cursor-pointer">
              Set up with your AI anyway
            </button>
          </form>
        )}
      </>
    );
  }

  return (
    <>
      {betaBanner}
      <div className="flex flex-col gap-1.5">
        <h1 className="page-title">Welcome, {name}</h1>
        <p className="text-ink-2 text-[15px]">
          {org.personal ? (
            <>
              We made <b className="text-ink font-semibold">{org.name}</b> for you. You&apos;re its
              Owner.
            </>
          ) : (
            <>
              You&apos;re {org.role === "admin" || org.role === "owner" ? "an" : "a"}{" "}
              {ROLE_LABEL[org.role]} of <b className="text-ink font-semibold">{org.name}</b>.
            </>
          )}
        </p>
      </div>

      <InviteList invites={invites} email={user.email} />

      <section aria-labelledby="first-brand" className="card flex flex-col gap-4 p-5 md:p-6">
        <h2 id="first-brand" className="text-base font-semibold">
          {org.personal ? "Set up your own business" : `${org.name} has no brands yet`}
        </h2>
        {mayAdd ? (
          <>
            <p className="text-ink-2">
              {org.name} has no brands yet. Add the business whose Instagram and Facebook Waggle
              should answer.
            </p>
            <AddBrandForm
              orgId={org.id}
              orgName={org.name}
              cancelHref="/orgs/settings/team"
              cancelLabel="Skip for now"
              submitLabel="Add your first brand"
              autoFocus={false}
            />
          </>
        ) : (
          <p className="text-ink-2">
            Only its Owners and Admins can add a brand. Once they do, it shows up here.
          </p>
        )}
      </section>

      <div className="flex flex-col gap-2">
        <Link
          href="/orgs/new"
          className={buttonVariants({ variant: "secondary", className: "w-fit" })}
        >
          Create another organization
        </Link>
        <span className="text-ink-3 text-sm">
          Another organization is for a separate business or client that pays its own bill.
        </span>
      </div>
    </>
  );
}

// T54 (design v3 "Organizations", OrgSignup): the first screen after sign-up, and the page for
// an organization with no brands yet.
async function WithParams({ searchParams }: PageProps<"/connect">) {
  const params = await searchParams;
  const { beta, trial, session_id, upgrade } = params;
  return (
    <>
      <Content beta={beta === "1"} params={params} />
      {/* The ads' StartTrial: Start my free month's success (card-first) or the old plan step. */}
      {(trial === "started" || upgrade === "started") && typeof session_id === "string" && (
        <Suspense fallback={null}>
          <TrialTag sessionId={session_id} />
        </Suspense>
      )}
    </>
  );
}

/** Back from the plan step's checkout: tell the ads a trial started (as Your plan does). */
async function TrialTag({ sessionId }: { sessionId: string }) {
  const org = await getOpenOrg();
  return org ? <TrialConversionTag sessionId={sessionId} orgId={org.id} /> : null;
}

export default function WelcomePage(props: PageProps<"/connect">) {
  return (
    <main className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-4 py-6 sm:gap-6 sm:py-10 md:px-8 md:py-12">
      <Suspense fallback={<SetupLoading />}>
        <WithParams {...props} />
      </Suspense>
    </main>
  );
}
