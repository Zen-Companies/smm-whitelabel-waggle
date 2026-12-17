import "server-only";
import { redirect } from "next/navigation";
import { getTenantFor } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import { loadDayPost } from "./day/store";
import { loadFirstPostScreen } from "./first-post-data";
import type { SavedPostStart } from "./first-post-flow";
import { savedPostDecision } from "./next-posts";
import { loadSavedPosts } from "./next-posts-data";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the first post's page opens with: for those who can post. */
export async function loadFirstPost({
  savedId = null,
  fresh = false,
  day = false,
}: {
  /** One of step 5's saved posts, from the photo step on. */
  savedId?: string | null;
  /** A new post after the first. */
  fresh?: boolean;
  /** The post approved in Your day with Waggle (17 Dec), filled in. */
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
  return {
    screen,
    saved,
    day: dayPost && { text: dayPost.text, idea: dayPost.idea, photo: dayPost.photo },
  };
}
