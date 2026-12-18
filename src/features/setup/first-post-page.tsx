import { connectAccount } from "@/features/accounts";
import { FirstPostFlow } from "./first-post-flow";
import { loadFirstPost } from "./first-post-page-data";
import { resumeConnect } from "./first-post";
import { ResumeConnect } from "./resume-connect";

/**
 * /setup/first-post (quiet accounts, part 2): steps 2 to 4, for those who can post. With
 * ?saved=<id> (part 3, 6b Option A): one of step 5's saved posts, from the photo step on.
 */
export async function FirstPostPage({
  savedId = null,
  fresh = false,
  connect = null,
  day = false,
}: {
  savedId?: string | null;
  /** A new post after the first (?new=1). */
  fresh?: boolean;
  /** Onboarding P10: back from the free month's checkout, the platform to connect now. */
  connect?: string | null;
  /** ?day=1: the post approved in Your day with Waggle (17 Dec), filled in. */
  day?: boolean;
}) {
  const { screen, saved, day: dayPost } = await loadFirstPost({ savedId, fresh, day });
  const resume = resumeConnect({
    connect,
    noCard: screen.noCard,
    connected: screen.connected,
  });
  return (
    <>
      {resume && <ResumeConnect platform={resume} action={connectAccount} />}
      <FirstPostFlow
        key={saved?.id ?? (fresh ? "new" : "first")}
        screen={screen}
        saved={saved}
        fresh={fresh && !saved}
        day={dayPost}
        connectAction={connectAccount}
      />
    </>
  );
}
