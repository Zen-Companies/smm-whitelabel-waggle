import { redirect } from "next/navigation";
import { connectAccount } from "@/features/accounts";
import { getTenantFor } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import { loadFirstPostScreen } from "./first-post-data";
import { FirstPostFlow, type SavedPostStart } from "./first-post-flow";
import { savedPostDecision } from "./next-posts";
import { resumeConnect } from "./first-post";
import { ResumeConnect } from "./resume-connect";
import { loadSavedPosts } from "./next-posts-data";
import { loadDayPost } from "./day/store";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const tenant = await getTenantFor("posts.write");
  if (!tenant) redirect("/setup");
  const db = getServiceClient();
  const screen = await loadFirstPostScreen(db, tenant);
  let saved: SavedPostStart | null = null;
  if (savedId && UUID.test(savedId)) {
    const post = (await loadSavedPosts(db, tenant.id)).find((p) => p.id === savedId);
    if (!post) redirect("/setup/waiting");
    saved = {
      id: post.id,
      title: post.title,
      text: post.text,
      used: savedPostDecision({ ...post, onFree: screen.noCard }) === "used",
    };
  }
  const dayPost = day && !saved && !fresh ? await loadDayPost(db, tenant.id) : null;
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
        day={dayPost && { text: dayPost.text, idea: dayPost.idea, photo: dayPost.photo }}
        connectAction={connectAccount}
      />
    </>
  );
}
