import Link from "next/link";
import { Suspense } from "react";
import { LOADING_WORDS, PageLoading } from "@/components/app/page-loading";
import { ConnectAfterPlan } from "@/features/accounts";
import { PromoPass, YourPlanSection } from "@/features/billing";
import { can, listMyOrgs } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { parseStartParam } from "@/lib/checkout-link";

export const metadata = { title: "Add more accounts" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Free flow (board "The whole Free flow", approved 1 Dec; Febron 2 Dec): "Add another account" and
 * the + chips open the plans on their own page, in setup's plain frame (wordmark only: no app
 * tabs, no banners), like /plan after sign-up. Just the plans; the chip's platform (?connect=)
 * connects right after paying, back on Your plan.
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
  return (
    <>
      <ConnectAfterPlan connect={params.connect} done={false} />
      {/* On a phone the plans come first (1 Dec): the promotion's pass from md up. */}
      <div className="hidden md:block">
        <PromoPass orgId={org.id} />
      </div>
      <YourPlanSection
        org={{ id: org.id, name: org.name, isOwner }}
        preCard
        highlight={picked === "team" ? "business" : undefined}
      />
      <Link href="/catch-up" className="text-ink-2 hover:text-ink self-start text-sm font-medium">
        ← Back to what’s waiting
      </Link>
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
