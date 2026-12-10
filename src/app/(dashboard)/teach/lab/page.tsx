import { LOADING_WORDS, PageLoading } from "@/components/app/page-loading";
import { Suspense } from "react";
import { OwnerLab } from "@/features/lab";
import { TeachHeader } from "@/components/app/teach-header";
import { ReadyLine } from "@/features/setup";

export const metadata = { title: "Testing" };

/** Testing, the owner's Lab (T35, T36; renamed 10 Dec): check Waggle before it replies on its own. */
export default function LabPage() {
  return (
    <main className="mx-auto flex w-full max-w-[1240px] flex-col gap-5 px-4 py-6 md:px-8">
      <TeachHeader>
        <Suspense fallback={null}>
          <ReadyLine />
        </Suspense>
      </TeachHeader>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="section-title">Testing</h2>
          <p className="text-ink-2">Check Waggle before it replies on its own.</p>
        </div>
        <span className="bg-subtle text-ink-2 flex min-h-9 items-center rounded-full px-3.5 text-sm">
          Practice only: nothing is posted
        </span>
      </header>
      <Suspense fallback={<PageLoading words={LOADING_WORDS.teach} />}>
        <OwnerLab />
      </Suspense>
    </main>
  );
}
