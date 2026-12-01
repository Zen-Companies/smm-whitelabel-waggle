import { Suspense } from "react";
import { SetupLoading } from "@/components/app/setup-loading";
import { MissedAnswerView } from "@/features/setup";

export const metadata = { title: "Answer what’s waiting" };

/** One at a time, with Waggle's reply ready (board "The whole Free flow", approved 1 Dec). */
export default function MissedAnswerPage() {
  return (
    <Suspense fallback={<SetupLoading />}>
      <MissedAnswerView />
    </Suspense>
  );
}
