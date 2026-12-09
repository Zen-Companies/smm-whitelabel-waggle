import Link from "next/link";
import { cn } from "cn";
import { getTenantFor } from "@/features/tenants";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { getServiceClient } from "@/lib/supabase/service";
import { getKnownCardDue } from "./next-posts";
import { parseReadAnswers } from "./quiet-path";
import { PRIMARY } from "./setup-frame";

/**
 * Today, for busy owners who want posts (quiet accounts, Which path, approved 4 Dec): once setup
 * is done, one card "Now let's get you known" → the first post's screens (paid rules apply).
 * Only with QUIET_PATH_ENABLED on.
 */
export async function GetKnownCard() {
  if (!quietPathEnabled()) return null;
  const tenant = await getTenantFor("posts.write");
  if (!tenant) return null;
  const { data } = await getServiceClient()
    .from("tenants")
    .select("read_path, read_answers, setup_done_at, first_post_id")
    .eq("id", tenant.id)
    .single();
  if (!data) return null;
  const want = parseReadAnswers(data.read_answers).want?.value ?? null;
  const due = getKnownCardDue({
    path: data.read_path,
    want,
    setupDone: !!data.setup_done_at,
    firstPostId: data.first_post_id,
  });
  if (!due) return null;
  return (
    <section className="border-honey-border bg-honey-tint flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[18px] border p-4">
      <div className="flex min-w-[220px] flex-1 flex-col gap-0.5">
        <h2 className="text-[15px] font-semibold">Now let’s get you known</h2>
        <p className="text-ink-2 m-0 text-[13.5px]">
          {want === "brand"
            ? "Post every week so more people nearby see your name."
            : "Posts that ask something get comments, and comments get you seen."}
        </p>
      </div>
      <Link href="/setup/first-post" className={cn(PRIMARY, "no-underline")}>
        Write your next post
      </Link>
    </section>
  );
}
