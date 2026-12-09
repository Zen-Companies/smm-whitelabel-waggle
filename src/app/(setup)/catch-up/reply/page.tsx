import { Suspense } from "react";
import { MissedAnswerLoading, MissedAnswerView } from "@/features/setup";

export const metadata = { title: "Answer what’s waiting" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** ?again=1 (What's waiting's "Keep going" / "Answer these N now"): every waiting message again. */
async function Body({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const platform =
    typeof params.platform === "string" && /^[a-z]{2,30}$/.test(params.platform)
      ? params.platform
      : null;
  return <MissedAnswerView fresh={params.again === "1"} platform={platform} />;
}

/** The chat with Worker Bee (boards approved 2 Dec): loading shows the chat with Worker Bee typing. */
export default function MissedAnswerPage(props: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<MissedAnswerLoading />}>
      <Body searchParams={props.searchParams} />
    </Suspense>
  );
}
