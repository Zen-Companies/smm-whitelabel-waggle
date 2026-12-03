import { notFound } from "next/navigation";
import { QuietSoon } from "@/features/setup";
import { quietPathEnabled } from "@/lib/flags/quiet-path";

export const metadata = { title: "Your next posts" };

/** "Plan my next posts" after the first post (part 3 builds it). Only with QUIET_PATH_ENABLED on. */
export default function NextPostsPage() {
  if (!quietPathEnabled()) notFound();
  return (
    <QuietSoon
      title="Your next posts"
      line="Planning your next posts with Waggle is coming next. Your first post is saved."
    />
  );
}
