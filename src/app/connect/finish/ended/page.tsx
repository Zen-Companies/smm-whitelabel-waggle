import { Suspense } from "react";
import { FinishEndedView, parseFinishEnded } from "@/features/accounts";

export const metadata = { title: "Finish connecting" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function Body({ searchParams }: { searchParams: SearchParams }) {
  const { why } = await searchParams;
  return <FinishEndedView why={parseFinishEnded(why)} />;
}

/** "Finish on my computer" (9 Dec): a used, expired or someone else's link, said in place. */
export default function FinishEndedPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="bg-page flex min-h-dvh items-start justify-center px-4 py-16">
      <Suspense fallback={<div className="card h-56 w-full max-w-[480px]" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
