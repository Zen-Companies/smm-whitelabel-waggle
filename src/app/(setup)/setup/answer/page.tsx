import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SetupLoading } from "@/components/app/setup-loading";
import { DmsAnswerView } from "@/features/setup";
import { quietPathEnabled } from "@/lib/flags/quiet-path";

export const metadata = { title: "Answer them" };

/**
 * Combined onboarding, part 2 (approved 5 Dec): Walter's 6 "Answer them", 6b "Sending" and 7
 * "Replies sent" on the DMs path. Only with QUIET_PATH_ENABLED on (the new flow's switch).
 */
export default function AnswerPage() {
  if (!quietPathEnabled()) notFound();
  return (
    <main className="mx-auto flex min-h-[calc(100dvh-64px)] w-full max-w-[640px] flex-col px-4 py-5 md:py-8">
      <Suspense fallback={<SetupLoading />}>
        <DmsAnswerView />
      </Suspense>
    </main>
  );
}
