import { Suspense } from "react";
import { SetupLoading } from "@/components/app/setup-loading";
import { DayPage } from "@/features/setup";

export const metadata = { title: "Your day with Waggle" };
/** Reading a website or a long PDF goes on after the answer (day/actions.ts). */
export const maxDuration = 120;

/**
 * Your day with Waggle (board RDayWithWaggle, approved 17 Dec; before it "Try Waggle first"): show
 * Waggle the business and see a finished day, before connecting anything. Setup's layout signs in
 * and frames it like Connect.
 */
export default function YourDayPage() {
  return (
    <main className="w-full px-4 py-6 sm:py-10">
      <Suspense fallback={<SetupLoading />}>
        <DayPage />
      </Suspense>
    </main>
  );
}
