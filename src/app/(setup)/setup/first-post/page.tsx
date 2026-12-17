import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SetupLoading } from "@/components/app/setup-loading";
import { FirstPostPage } from "@/features/setup";
import { quietPathEnabled } from "@/lib/flags/quiet-path";

export const metadata = { title: "Your first post" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function Body({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const saved = typeof params.saved === "string" ? params.saved : null;
  // ?new=1: another post by hand (decision 6: Free owners keep posting to their 1 account).
  return (
    <FirstPostPage
      savedId={saved}
      fresh={params.new === "1"}
      day={params.day === "1"}
      connect={typeof params.connect === "string" ? params.connect : null}
    />
  );
}

/**
 * Quiet accounts' first post (board approved 4 Dec): What's new this week → a photo or video →
 * Here's your post → live. ?saved=<id>: one of the 3 saved posts, posted by hand (6b); ?new=1 a
 * new post after the first (Free posts by hand to its 1 account, 5 Dec). Only with
 * QUIET_PATH_ENABLED on.
 */
export default function FirstPost(props: { searchParams: SearchParams }) {
  if (!quietPathEnabled()) notFound();
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-[640px] px-4">
          <SetupLoading />
        </main>
      }
    >
      <Body searchParams={props.searchParams} />
    </Suspense>
  );
}
