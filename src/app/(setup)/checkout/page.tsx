import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LOADING_WORDS, PageLoading } from "@/components/app/page-loading";
import { CheckoutPageView, parseCheckoutPage } from "@/features/billing";
import { can } from "@/features/orgs";
import { waitingSummary } from "@/features/setup";
import { getCurrentTenant } from "@/features/tenants";
import { recordScreen } from "@/lib/journey";
import { getServiceClient } from "@/lib/supabase/service";

export const metadata = { title: "Start your free month" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Our own checkout page (board "Embedded checkout", approved 3 Dec). Only the Owner pays. */
async function Body({ searchParams }: { searchParams: SearchParams }) {
  const [params, tenant] = await Promise.all([searchParams, getCurrentTenant()]);
  const page = parseCheckoutPage(params);
  if (!page) redirect("/connect-more");
  if (!can(tenant.role, "billing.view")) redirect("/connect-more");
  const [waiting] = await Promise.all([
    waitingSummary(tenant.id),
    recordScreen(getServiceClient(), {
      userId: tenant.userId,
      screen: "checkout",
      part: page.plan,
      organizationId: tenant.organizationId,
      tenantId: tenant.id,
    }),
  ]);
  return (
    <CheckoutPageView
      orgId={tenant.organizationId}
      page={page}
      businessName={tenant.name || null}
      waiting={waiting}
    />
  );
}

export default function CheckoutPage(props: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<PageLoading words={LOADING_WORDS.plan} />}>
      <Body searchParams={props.searchParams} />
    </Suspense>
  );
}
