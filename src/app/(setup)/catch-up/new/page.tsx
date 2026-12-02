import { Suspense } from "react";
import { LOADING_WORDS, PageLoading } from "@/components/app/page-loading";
import { NewPlatformView } from "@/features/setup";

export const metadata = { title: "What you missed" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function Body({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  // A connect's return drops ?platform= and adds ?connecting= (and ?connect_error= when it failed).
  return (
    <NewPlatformView
      platform={params.platform ?? params.connecting}
      failed={typeof params.connect_error === "string"}
    />
  );
}

/** After the card, the platform they paid for: connecting, reading, what you missed (2 Dec). */
export default function NewPlatformPage(props: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<PageLoading words={LOADING_WORDS.inbox} />}>
      <Body searchParams={props.searchParams} />
    </Suspense>
  );
}
