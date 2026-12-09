import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { loadOnItsOwnWeek, onItsOwnRows } from "@/features/automations";

/**
 * "On its own this week" (Automations round 2, board 3, approved 9 Dec): one quiet grouped list
 * under the tiles, only when something ran this week (decision 3): DMs sent from comment words,
 * story mentions thanked (Zernio's run logs) and quiet leads followed up (our own records). It
 * streams in its own Suspense, so Today never waits for it; on any failure it just isn't shown.
 */
export async function OnItsOwnWeek({
  tenantId,
  profileId,
}: {
  tenantId: string;
  profileId: string | null;
}) {
  const counts = await loadOnItsOwnWeek(tenantId, profileId);
  const rows = counts ? onItsOwnRows(counts) : [];
  if (!rows.length) return null;
  return (
    <section aria-labelledby="on-its-own-title" className="flex flex-col">
      <Link
        href="/teach/automations"
        className="text-ink-3 hover:text-ink inline-flex items-center gap-1 self-start px-4 pb-1.5 text-[13px] font-semibold no-underline"
      >
        <span id="on-its-own-title">On its own this week</span>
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
