import { Suspense } from "react";
import { SetupLoading } from "@/components/app/setup-loading";
import { MissedReturnView } from "@/features/setup";

export const metadata = { title: "What’s waiting" };

/** Free Owners open here once per visit (board "The whole Free flow", approved 1 Dec). */
export default function MissedPage() {
  return (
    <Suspense fallback={<SetupLoading />}>
      <MissedReturnView />
    </Suspense>
  );
}
