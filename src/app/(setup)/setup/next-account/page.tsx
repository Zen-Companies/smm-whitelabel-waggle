import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SetupLoading } from "@/components/app/setup-loading";
import { NextAccountView } from "@/features/setup";
import { quietPathEnabled } from "@/lib/flags/quiet-path";

export const metadata = { title: "Connect your next account" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function Body({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  return (
    <NextAccountView
      connect={typeof params.connect === "string" ? params.connect : null}
      fromCheckout={params.checkout === "done"}
    />
  );
}

/**
 * Combined onboarding, part 2 (approved 5 Dec): Walter's 9b, where the free month's checkout from
 * the DMs path returns. Only with QUIET_PATH_ENABLED on.
 */
export default function NextAccountPage(props: { searchParams: SearchParams }) {
  if (!quietPathEnabled()) notFound();
  return (
    <main className="mx-auto flex min-h-[calc(100dvh-64px)] w-full max-w-[640px] flex-col px-4 py-5 md:py-8">
      <Suspense fallback={<SetupLoading />}>
        <Body searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
