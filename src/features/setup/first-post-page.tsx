import { redirect } from "next/navigation";
import { getTenantFor } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import { loadFirstPostScreen } from "./first-post-data";
import { FirstPostFlow } from "./first-post-flow";

/** /setup/first-post (quiet accounts, part 2): steps 2 to 4, for those who can post. */
export async function FirstPostPage() {
  const tenant = await getTenantFor("posts.write");
  if (!tenant) redirect("/setup");
  const screen = await loadFirstPostScreen(getServiceClient(), tenant);
  return <FirstPostFlow screen={screen} />;
}
