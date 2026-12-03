import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SetupLoading } from "@/components/app/setup-loading";
import { FirstPostPage } from "@/features/setup";
import { quietPathEnabled } from "@/lib/flags/quiet-path";

export const metadata = { title: "Your first post" };

/**
 * Quiet accounts' first post (board approved 4 Dec): What's new this week → a photo or video →
 * Here's your post → live. Only with QUIET_PATH_ENABLED on.
 */
export default function FirstPost() {
  if (!quietPathEnabled()) notFound();
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-[640px] px-4">
          <SetupLoading />
        </main>
      }
    >
      <FirstPostPage />
    </Suspense>
  );
}
