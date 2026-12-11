import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SetupLoading } from "@/components/app/setup-loading";
import { BackGuard, ConnectedView } from "@/features/setup";
import { quietPathEnabled } from "@/lib/flags/quiet-path";

export const metadata = { title: "Getting Today ready" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function Body({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  return (
    <ConnectedView
      connecting={typeof params.connecting === "string" ? params.connecting : null}
      failed={!!params.connect_error || !!params.error}
    />
  );
}

/**
 * Combined onboarding, part 2 (approved 5 Dec): Walter's 10, the waggle dance after 9b's Connect,
 * then Today. Only with QUIET_PATH_ENABLED on.
 */
export default function ConnectedPage(props: { searchParams: SearchParams }) {
  if (!quietPathEnabled()) notFound();
  return (
    <main className="mx-auto flex min-h-[calc(100dvh-64px)] w-full max-w-[640px] flex-col px-4 py-5">
      <Suspense fallback={<SetupLoading />}>
        <Body searchParams={props.searchParams} />
      </Suspense>
      {/* The Back rule's exception 2 (onboarding P9, 11 Dec): Back never reopens the platform's
          sign-in; it goes to Connect your next account. */}
      <BackGuard to="/setup/next-account" />
    </main>
  );
}
