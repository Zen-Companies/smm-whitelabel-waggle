import Link from "next/link";
import { Suspense } from "react";
import { LOADING_WORDS, PageLoading } from "@/components/app/page-loading";
import { NEXT_POSTS_FROM, PromoPass, YourPlanSection } from "@/features/billing";
import { can, listMyOrgs } from "@/features/orgs";
import {
  DmsPlanView,
  EngagementPlanView,
  FIRST_POST_FROM,
  PlatformsHook,
  WorkerBeeHook,
} from "@/features/setup";
import { getCurrentTenant } from "@/features/tenants";
import { parseStartParam } from "@/lib/checkout-link";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { recordScreen } from "@/lib/journey";
import { EXIT_PLAN_FROM } from "@/lib/setup/onboarding";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";

export const metadata = { title: "Add more platforms" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Pick a plan (board "The Free flow, screen by screen", screen 8, approved 2 Dec): "Add another
 * platform" and the + chips open the plans on their own page, in setup's plain frame. It never
 * names their plan; the chip's platform (?connect=) connects right after the card. Stripe's Cancel
 * (or a refused card) comes back here with ?checkout=cancelled.
 */
async function Body({ searchParams }: { searchParams: SearchParams }) {
  const [params, tenant, orgs] = await Promise.all([
    searchParams,
    getCurrentTenant(),
    listMyOrgs(),
  ]);
  const org = orgs.find((o) => o.id === tenant.organizationId);
  if (!org) return null;
  const isOwner = can(org.role, "billing.view");
  if (!isOwner) {
    return (
      <p className="text-ink-2">
        The Owner picks the plan. <Link href="/today">Go to Today</Link>
      </p>
    );
  }
  const picked = parseStartParam(
    typeof params.start === "string"
      ? params.start
      : typeof params.pick === "string"
        ? params.pick
        : null,
  );
  // Combined onboarding, part 2 (approved 5 Dec): from the DMs path, Walter's 8 worded for adding
  // accounts, and Business's Talk to us (8a) in place. Other entry points are unchanged.
  if (quietPathEnabled() && params.from === "dms") {
    await recordScreen(getServiceClient(), {
      userId: tenant.userId,
      screen: "plan",
      part: params.talk === "1" ? "talk_to_us" : "dms",
      organizationId: tenant.organizationId,
      tenantId: tenant.id,
    });
    const user = await getCurrentUser();
    const full = (user.user_metadata?.full_name as string | undefined)?.trim();
    return (
      <DmsPlanView
        tenantId={tenant.id}
        businessName={tenant.name || ""}
        firstName={full ? (full.split(/\s+/)[0] ?? null) : null}
        connect={typeof params.connect === "string" ? params.connect : null}
        talk={params.talk === "1"}
        cancelled={params.checkout === "cancelled"}
        cameFrom={typeof params.back === "string" ? params.back : null}
      />
    );
  }
  // Onboarding P5 (owner, 11 Dec): every way out of onboarding without a card lands here first:
  // one focused offer and Not now to Today (never the app's /plan page).
  if (quietPathEnabled() && params.from === EXIT_PLAN_FROM) {
    await recordScreen(getServiceClient(), {
      userId: tenant.userId,
      screen: "plan",
      part: "exit",
      organizationId: tenant.organizationId,
      tenantId: tenant.id,
    });
    return (
      <EngagementPlanView tenantId={tenant.id} cancelled={params.checkout === "cancelled"} exit />
    );
  }
  const aiLead = params.why === "ai";
  // From setup's "Your next 3 posts are ready" (6a, approved 4 Dec): a heading for posting, Solo
  // alone, Team behind a quiet link. Everyone else's plan page is unchanged.
  const posts = quietPathEnabled() && params.from === NEXT_POSTS_FROM;
  const allPlans = params.all === "1";
  const fromPost = quietPathEnabled() && params.from === FIRST_POST_FROM;
  // Combined onboarding, part 3 (approved 5 Dec): Walter's Q6 on lane 3; "See Team and Business
  // plans" (?all=1) opens the full plan page below.
  if (posts && !allPlans) {
    await recordScreen(getServiceClient(), {
      userId: tenant.userId,
      screen: "plan",
      part: "posts",
      organizationId: tenant.organizationId,
      tenantId: tenant.id,
    });
    return <EngagementPlanView tenantId={tenant.id} cancelled={params.checkout === "cancelled"} />;
  }
  // "See Team and Business plans" (HIG pass, 7 Dec): the DMs path's plan page (Team opens in
  // place, Business talks to us), with lane 3's returns, instead of the older full plan page.
  if (posts && allPlans) {
    const user = await getCurrentUser();
    const full = (user.user_metadata?.full_name as string | undefined)?.trim();
    return (
      <DmsPlanView
        tenantId={tenant.id}
        businessName={tenant.name || ""}
        firstName={full ? (full.split(/\s+/)[0] ?? null) : null}
        connect={typeof params.connect === "string" ? params.connect : null}
        talk={params.talk === "1"}
        cancelled={params.checkout === "cancelled"}
        lane="posts"
      />
    );
  }
  // Recorded by the page (audit, 3 Dec): moving here inside the app never re-runs the layout.
  await recordScreen(getServiceClient(), {
    userId: tenant.userId,
    screen: "plan",
    part: posts ? "posts" : aiLead ? "worker_bee" : "platforms",
    organizationId: tenant.organizationId,
    tenantId: tenant.id,
  });
  return (
    <>
      {/* The way back sits on top (Febron, 2 Dec). */}
      {/* From "+ Add" on the first post's preview (owner's feedback 4 Dec): back to that post. */}
      <Link
        href={posts ? "/setup/next-posts" : fromPost ? "/setup/first-post" : "/catch-up"}
        className="text-ink-2 hover:text-ink self-start text-sm font-medium"
      >
        {posts
          ? "← Back to your posts"
          : fromPost
            ? "← Back to your post"
            : "← Back to what’s waiting"}
      </Link>
      {/* Two wordings by why they came (approved 2 Dec): ?why=ai from Worker Bee leads with it. */}
      {posts ? (
        <PlatformsHook
          tenantId={tenant.id}
          connect={null}
          title="Post everywhere and plan your month"
        />
      ) : aiLead ? (
        <WorkerBeeHook />
      ) : (
        <PlatformsHook tenantId={tenant.id} connect={params.connect} />
      )}
      {params.checkout === "cancelled" && (
        <p
          role="status"
          className="border-honey-border bg-honey-tint rounded-xl border px-4 py-3 text-sm"
        >
          No card was added, so nothing changed. Try again, or use another card.
        </p>
      )}
      {/* On a phone only the pass's top shows (2 Dec): the price and its button are cut. */}
      <PromoPass orgId={org.id} trimOnPhone />
      <YourPlanSection
        org={{ id: org.id, name: org.name, isOwner }}
        preCard
        highlight={!posts && picked === "team" ? "business" : undefined}
        connect={!posts && typeof params.connect === "string" ? params.connect : null}
        lead={posts ? "posts" : aiLead ? "ai" : "platforms"}
        only={posts && !allPlans ? "solo" : undefined}
        next={posts ? NEXT_POSTS_FROM : undefined}
      />
      {posts && !allPlans && (
        <Link
          href={`/connect-more?from=${NEXT_POSTS_FROM}&all=1`}
          className="text-ink-2 hover:text-ink self-center text-sm font-medium underline"
        >
          Want Team instead?
        </Link>
      )}
    </>
  );
}

export default function AddAccountsPage(props: { searchParams: SearchParams }) {
  return (
    <main className="mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-4 py-5 md:px-8 md:py-6">
      <Suspense fallback={<PageLoading words={LOADING_WORDS.plan} />}>
        <Body searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
