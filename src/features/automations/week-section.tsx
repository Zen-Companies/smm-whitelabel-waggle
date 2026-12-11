import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { AUTOMATIONS_WEEK_TITLE, automationsWeekRows } from "./week";
import { loadAutomationsWeek } from "./week-data";
import { automationsHref } from "@/lib/routes";

/**
 * "Automations this week" (Automations round 2, board 3, approved 9 Dec; renamed from "On its own
 * this week" and linked to the Automations page, board "RAutomationsPage", 11 Dec): one quiet
 * grouped list, only when something ran this week (decision 3): DMs sent from comment words,
 * story mentions thanked (Zernio's run logs) and quiet leads followed up (our own records). Today
 * and the no-card home show it. It streams in its own Suspense, so the page never waits for it;
 * on any failure it just isn't shown.
 */
export async function AutomationsWeek({
  tenantId,
  profileId,
}: {
  tenantId: string;
  profileId: string | null;
}) {
  const counts = await loadAutomationsWeek(tenantId, profileId);
  const rows = counts ? automationsWeekRows(counts) : [];
  if (!rows.length) return null;
  return (
    <section aria-labelledby="automations-week-title" className="flex flex-col">
      <Link
        href={automationsHref("mine")}
        className="text-ink-3 hover:text-ink inline-flex min-h-11 items-center gap-1 self-start px-4 text-[13px] font-semibold no-underline"
      >
        <span id="automations-week-title">{AUTOMATIONS_WEEK_TITLE}</span>
        <ChevronRight className="size-4" aria-hidden />
      </Link>
      <ul className="bg-surface border-line divide-line flex flex-col divide-y overflow-hidden rounded-xl border">
        {rows.map((r) => (
          <li key={r.line} className="flex min-h-12 items-center gap-3 px-4 py-2.5">
            <b className="font-display min-w-[28px] text-[18px] leading-none font-semibold">
              {r.count}
            </b>
            <span className="text-ink-2 text-[14px]">{r.line}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
