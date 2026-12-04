import { redirect } from "next/navigation";
import { getTenantFor } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import { loadNextPostsScreen } from "./next-posts-data";
import { NextPostsFlow } from "./next-posts-flow";

/** /setup/next-posts (quiet accounts, part 3): step 5, for those who can post. */
export async function NextPostsPage() {
  const tenant = await getTenantFor("posts.write");
  if (!tenant) redirect("/setup");
  const screen = await loadNextPostsScreen(getServiceClient(), tenant);
  return <NextPostsFlow screen={screen} />;
}
