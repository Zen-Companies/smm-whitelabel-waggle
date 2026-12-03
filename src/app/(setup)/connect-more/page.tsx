import Link from "next/link";
import { Suspense } from "react";
import { LOADING_WORDS, PageLoading } from "@/components/app/page-loading";
import { PromoPass, YourPlanSection } from "@/features/billing";
import { can, listMyOrgs } from "@/features/orgs";
import { PlatformsHook, WorkerBeeHook } from "@/features/setup";
import { getCurrentTenant } from "@/features/tenants";
import { parseStartParam } from "@/lib/checkout-link";
import { recordScreen } from "@/lib/journey";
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
  const aiLead = params.why === "ai";
  // Recorded by the page (audit, 3 Dec): moving here inside the app never re-runs the layout.
  await recordScreen(getServiceClient(), {
    userId: tenant.userId,
    screen: "plan",
    part: aiLead ? "worker_bee" : "platforms",
    organizationId: tenant.organizationId,
    tenantId: tenant.id,
  });
  return (
    <>
      {/* The way back sits on top (Febron, 2 Dec). */}
      <Link href="/catch-up" className="text-ink-2 hover:text-ink self-start text-sm font-medium">
        ← Back to what’s waiting
      </Link>
      {/* Two wordings by why they came (approved 2 Dec): ?why=ai from Worker Bee leads with it. */}
      {aiLead ? <WorkerBeeHook /> : <PlatformsHook tenantId={tenant.id} connect={params.connect} />}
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
        highlight={picked === "team" ? "business" : undefined}
        connect={typeof params.connect === "string" ? params.connect : null}
        lead={aiLead ? "ai" : "platforms"}
      />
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
