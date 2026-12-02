import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
import { platformLabel } from "@/lib/social/platforms";
import type { WaitingGroup } from "./answer-queue";

/**
 * What's waiting, row by row (board "What's waiting: the rows stand out", approved 2 Dec): each
 * group is a row with the platform's logo and a big number. DMs that close soon in a warm
 * red-orange (urgent, not lost), comments in honey. One pair of rows per platform.
 */
export function WaitingRows({ groups }: { groups: readonly WaitingGroup[] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {groups.flatMap((g) => [
        g.dms > 0 && (
          <WaitRow key={`${g.platform}-dm`} platform={g.platform} count={g.dms} tone="urgent">
            <b className="font-semibold">
              DM{g.dms === 1 ? "" : "s"} close{g.dms === 1 ? "s" : ""} soon
            </b>
            {g.closeSoon.length > 0 && (
              <span className="block opacity-90">
                {g.closeSoon.map((c) => `${c.author} in ${c.hours} h`).join(", ")}
              </span>
            )}
          </WaitRow>
        ),
        g.comments > 0 && (
          <WaitRow
            key={`${g.platform}-comment`}
            platform={g.platform}
            count={g.comments}
            tone="honey"
          >
            <b className="font-semibold">comment{g.comments === 1 ? "" : "s"}</b> waiting for a
            reply
          </WaitRow>
        ),
      ])}
    </ul>
  );
}

function WaitRow({
  platform,
  count,
  tone,
  children,
}: {
  platform: string;
  count: number;
  tone: "urgent" | "honey";
  children: React.ReactNode;
}) {
  return (
    <li
      className={cn(
        "flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm",
        tone === "urgent"
          ? "border-urgent-border bg-urgent-soft text-urgent"
          : "border-honey-border bg-honey-tint text-ink",
      )}
    >
      <PlatformMark platform={platform} size={26} />
      <b className="font-display min-w-7 text-[26px] leading-none font-bold tabular-nums">
        {count}
      </b>
      <span className="min-w-0">
        {children}
        <span className="sr-only"> on {platformLabel(platform)}</span>
      </span>
    </li>
  );
}
