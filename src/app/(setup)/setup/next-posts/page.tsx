import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SetupLoading } from "@/components/app/setup-loading";
import { NextPostsPage } from "@/features/setup";
import { quietPathEnabled } from "@/lib/flags/quiet-path";

export const metadata = { title: "Your next posts" };

/**
 * Step 5 "Your next 3 posts are ready" (quiet accounts, board approved 4 Dec), from "Plan my next
 * posts" after the first post. Only with QUIET_PATH_ENABLED on.
 */
export default function NextPosts() {
  if (!quietPathEnabled()) notFound();
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-[720px] px-4">
          <SetupLoading />
        </main>
      }
    >
      <NextPostsPage />
    </Suspense>
  );
}
