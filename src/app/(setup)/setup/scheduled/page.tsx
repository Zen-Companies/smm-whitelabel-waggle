import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SetupLoading } from "@/components/app/setup-loading";
import { ScheduledView } from "@/features/setup";
import { quietPathEnabled } from "@/lib/flags/quiet-path";

export const metadata = { title: "Your posts are scheduled" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function Body({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  return (
    <ScheduledView
      fromCheckout={params.checkout === "done"}
      connect={typeof params.connect === "string" ? params.connect : null}
    />
  );
}

/**
 * "You're on Solo" with the 3 saved posts scheduled (quiet accounts, board approved 4 Dec): where
 * the free month's checkout from the saved posts returns. Only with QUIET_PATH_ENABLED on.
 */
export default function ScheduledPage(props: { searchParams: SearchParams }) {
  if (!quietPathEnabled()) notFound();
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-[560px] px-4">
          <SetupLoading />
        </main>
      }
    >
      <Body searchParams={props.searchParams} />
    </Suspense>
  );
}
