import { Suspense } from "react";
import { MissedAnswerLoading, MissedAnswerView } from "@/features/setup";

export const metadata = { title: "Answer what’s waiting" };

/** The chat with Worker Bee (boards approved 2 Dec): loading shows the chat with Worker Bee typing. */
export default function MissedAnswerPage() {
  return (
    <Suspense fallback={<MissedAnswerLoading />}>
      <MissedAnswerView />
    </Suspense>
  );
}
