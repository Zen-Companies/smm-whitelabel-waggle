import { notFound } from "next/navigation";
import { FirstPostSoon } from "@/features/setup";
import { quietPathEnabled } from "@/lib/flags/quiet-path";

export const metadata = { title: "Your first post" };

/** Quiet accounts' "Write my first post" (part 2 builds it): only with QUIET_PATH_ENABLED on. */
export default function FirstPostPage() {
  if (!quietPathEnabled()) notFound();
  return <FirstPostSoon />;
}
