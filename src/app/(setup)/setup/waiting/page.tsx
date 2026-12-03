import { notFound } from "next/navigation";
import { QuietSoon } from "@/features/setup";
import { quietPathEnabled } from "@/lib/flags/quiet-path";

export const metadata = { title: "What’s waiting" };

/** "Done for now" after the first post (part 3 builds it). Only with QUIET_PATH_ENABLED on. */
export default function WaitingPage() {
  if (!quietPathEnabled()) notFound();
  return (
    <QuietSoon
      title="Done for now"
      line="Your first post is out. The new What’s waiting, with your posts first, is coming next."
    />
  );
}
