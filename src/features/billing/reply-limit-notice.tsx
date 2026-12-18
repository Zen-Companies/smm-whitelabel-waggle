import Link from "next/link";
import { CombMeter } from "@/components/app/bee-plan";
import { getServiceClient } from "@/lib/supabase/service";
import { loadReplyLimitToday } from "./reply-limit-today";
import { upgradeHref } from "./upgrade";
import { loadPlans } from "./usage";

/**
 * Replies running low (Pricing Bible; canvas "Settings · Your plan, with the bee"): the 80% note
 * on Today. Out of replies is the banner on every page and its pop-up once a session (Walter's
 * flow, 20 Nov; BillingHost), so it isn't repeated here. Nothing while plan limits are off or
 * there's no plan.
 */
export async function ReplyLimitNotice({
  orgId,
  where,
}: {
  orgId: string;
  isOwner: boolean;
  where: "today" | "inbox";
}) {
  if (where !== "today") return null;
  const today = await loadReplyLimitToday(orgId);
  if (!today) return null;
  const { note, limit, free } = today;
  const db = getServiceClient();
  // Walter's playbook (25 Nov): the link names what it gets, from Solo's number (Staff → Plans).
  const soloReplies = free ? (await loadPlans(db)).solo.replies : null;
  return (
    <section
      role="status"
      className="border-honey-border bg-honey-tint flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
    >
      <span className="flex min-w-[200px] flex-1 flex-wrap items-center gap-3">
        <CombMeter used={limit.used} allowance={limit.allowance} size={11} />
        <span className="min-w-[200px] flex-1 text-sm">
          <b>{note.title}</b> {note.body}
        </span>
      </span>
      <Link
        href={free ? upgradeHref("replies", "/today") : upgradeHref("top_up", "/today")}
        className="action-link text-sm"
      >
        {soloReplies !== null
          ? `Get ${soloReplies.toLocaleString("en-US")} replies`
          : "Get more replies"}
      </Link>
    </section>
  );
}
