import { LOADING_WORDS, PageLoading } from "@/components/app/page-loading";
import { Suspense } from "react";
import { IdleNotice } from "@/features/idle";
import { FreeTodayOr, GetKnownCard } from "@/features/setup";
import { TodayView } from "@/features/today";
import { PlanNote } from "../plan-note";

export const metadata = { title: "Today" };

export default function TodayPage() {
  return (
    <>
      <Suspense fallback={null}>
        <div className="mx-auto w-full max-w-[1320px] px-4 pt-6 empty:hidden md:px-6">
          <IdleNotice />
        </div>
      </Suspense>
      <Suspense fallback={null}>
        <div className="mx-auto w-full max-w-[1320px] px-4 pt-6 empty:hidden md:px-6">
          <PlanNote where="today" />
        </div>
      </Suspense>
      {/* Busy owners who want posts (quiet accounts, 4 Dec): one card once setup is done. */}
      <Suspense fallback={null}>
        <div className="mx-auto w-full max-w-[1320px] px-4 pt-6 empty:hidden md:px-6">
          <GetKnownCard />
        </div>
      </Suspense>
      <Suspense fallback={<PageLoading words={LOADING_WORDS.today} />}>
        {/* Combined onboarding, part 4 (QUIET_PATH_ENABLED): Free owners see Walter's Free home. */}
        <FreeTodayOr>
          <TodayView />
        </FreeTodayOr>
      </Suspense>
    </>
  );
}
