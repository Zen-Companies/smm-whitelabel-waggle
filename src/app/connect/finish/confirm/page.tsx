import { Suspense } from "react";
import { FinishConfirmView } from "@/features/accounts";

export const metadata = { title: "Finish connecting", robots: { index: false } };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function Body({ searchParams }: { searchParams: SearchParams }) {
  const { t } = await searchParams;
  return <FinishConfirmView token={typeof t === "string" ? t : undefined} />;
}

/** "Finish on my computer" (9 Dec): one tap spends the link, so a mail scanner opening it can't. */
export default function FinishConfirmPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="bg-page flex min-h-dvh items-start justify-center px-4 py-16">
      <Suspense fallback={<div className="card h-56 w-full max-w-[480px]" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
