import { LOADING_WORDS, PageLoading } from "@/components/app/page-loading";
import { Suspense } from "react";
import { PauseControl } from "@/features/approvals";
import { AutomationsView } from "@/features/automations";
import { kindFromProfile } from "@/features/setup";

export const metadata = { title: "Automations" };

// Plain props type: the generated route types need `next typegen`.
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** The business type key from the profile, for the Inbox suggestions. */
const businessType = (profile: string) => kindFromProfile(profile)?.key ?? null;

async function View({ searchParams }: Props) {
  // `followups=on`: after paying for follow-ups (Playbook round 2), its editor opens switched on.
  const { followups } = await searchParams;
  return (
    <AutomationsView
      pause={<PauseControl place="automations" />}
      followupsOn={followups === "on"}
      businessType={businessType}
    />
  );
}

/**
 * Automations, its own page (board "RAutomationsPage", approved 11 Dec; was Teach Waggle →
 * Automations): the chat area and My automations (`?view=mine`: the full list). The screen
 * switches between them in the browser.
 */
export default function AutomationsPage({ searchParams }: Props) {
  return (
    <main className="mx-auto flex w-full max-w-[1240px] flex-col gap-4 px-4 py-6 md:px-8">
      <Suspense fallback={<PageLoading words={LOADING_WORDS.automations} />}>
        <View searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
