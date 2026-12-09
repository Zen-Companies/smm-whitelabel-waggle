import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SetupLoading } from "@/components/app/setup-loading";
import { WaitingPostsView } from "@/features/setup";
import { quietPathEnabled } from "@/lib/flags/quiet-path";

export const metadata = { title: "What’s waiting" };

/**
 * 6b "What's waiting", Option A (quiet accounts, board approved 4 Dec): "Done for now" after the
 * first post and "Not now" on step 5. The posts first, then the messages. Only with
 * QUIET_PATH_ENABLED on.
 */
export default function WaitingPage() {
  if (!quietPathEnabled()) notFound();
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-[640px] px-4">
          <SetupLoading />
        </main>
      }
    >
      <WaitingPostsView />
    </Suspense>
  );
}
