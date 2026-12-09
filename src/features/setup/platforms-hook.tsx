import { Check } from "lucide-react";
import { cn } from "cn";
import { BeeBody } from "@/components/app/bee";
import { PlatformMark } from "@/components/app/platform-mark";
import { countsAsAccount } from "@/features/billing";
import { loadPlatformStatuses, statusOf } from "@/features/platforms";
import { isPlatformId, PLATFORM_IDS, platformLabel } from "@/lib/social/platforms";
import { getServiceClient } from "@/lib/supabase/service";

// The top of the plan picker before the card (board "The Free flow, screen by screen", screen 8,
// approved 2 Dec): it never names their plan. "Connect TikTok and more" when a chip brought them,
// then "You're using 1 of 21 places customers message you" (Febron, 2 Dec): every place a plan's
// accounts cover (social and messaging, email, RCS, iMessage; not Phone and Texts, which don't
// count), Coming soon ones included, with their logos: connected in colour with a tick, the rest
// greyed, Coming soon marked.

/** Pure: "You're using 1 of 21 places customers message you". */
export function usingLine(using: number, of: number, verb: "message" | "find" = "message"): string {
  return `You’re using ${using} of ${of} place${of === 1 ? "" : "s"} customers ${verb} you`;
}

export type PlaceState = "connected" | "available" | "soon";

/** Pure: the places a plan's accounts cover, connected first, then the rest, then Coming soon. */
export function placesFor(
  ids: readonly string[],
  status: (id: string) => string,
  connected: ReadonlySet<string>,
): { id: string; state: PlaceState }[] {
  const rank: Record<PlaceState, number> = { connected: 0, available: 1, soon: 2 };
  return ids
    .filter((id) => countsAsAccount(id) && status(id) !== "hidden")
    .map((id) => ({
      id,
      state: (connected.has(id)
        ? "connected"
        : status(id) === "soon"
          ? "soon"
          : "available") as PlaceState,
    }))
    .sort((a, b) => rank[a.state] - rank[b.state]);
}

export async function PlatformsHook({
  tenantId,
  connect,
  title,
}: {
  tenantId: string;
  connect: unknown;
  /** From setup's 3 saved posts (6a, 4 Dec): "Post everywhere and plan your month". */
  title?: string;
}) {
  const db = getServiceClient();
  const [{ data: accounts }, statuses] = await Promise.all([
    db.from("social_accounts").select("platform").eq("tenant_id", tenantId),
    loadPlatformStatuses(db),
  ]);
  const connected = new Set((accounts ?? []).map((a) => a.platform));
  const places = placesFor(PLATFORM_IDS, (id) => statusOf(statuses, id), connected);
  const using = places.filter((p) => p.state === "connected").length;
  const one = Array.isArray(connect) ? connect[0] : connect;
  const platform = typeof one === "string" && isPlatformId(one) ? one : null;
  return (
    <div className="flex flex-col gap-2">
      <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
        {title ?? (platform ? `Connect ${platformLabel(platform)} and more` : "Add more places")}
      </h1>
      <p className="text-ink-2 text-[14px]">
        <b className="text-ink font-semibold">
          {usingLine(using, places.length, title ? "find" : "message")}
        </b>
      </p>
      <ul className="flex flex-wrap items-center gap-1.5" aria-label="Where customers message you">
        {places.map((p) => (
          <li
            key={p.id}
            title={`${platformLabel(p.id)}${p.state === "soon" ? " · coming soon" : p.state === "connected" ? " · connected" : ""}`}
            className="relative"
          >
            {/* Only connected places are in colour; every other one is greyed alike, the one a
                chip brought them for too (the heading names it) (Febron, 2 Dec). */}
            <span className={cn("block", p.state !== "connected" && "opacity-40 grayscale")}>
              <PlatformMark platform={p.id} size={26} />
            </span>
            {p.state === "connected" && (
              <span className="bg-success absolute -right-1 -bottom-1 grid size-3.5 place-items-center rounded-full border-2 border-[var(--page)] text-white">
                <Check className="size-2" strokeWidth={4} aria-hidden />
              </span>
            )}
            {p.state === "soon" && (
              <span className="bg-ink text-surface absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full px-1 text-[8px] leading-[11px] font-bold">
                soon
              </span>
            )}
            <span className="sr-only">
              {platformLabel(p.id)}
              {p.state === "connected" ? ", connected" : p.state === "soon" ? ", coming soon" : ""}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The plan page's heading when they came for a paid feature (board "Two wordings, by why they
 * came", approved 2 Dec): Worker Bee with the pop-up's round bee badge, not the platforms count.
 */
export function WorkerBeeHook() {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="bg-surface grid size-10 shrink-0 place-items-center rounded-full shadow-[inset_0_0_0_1px_rgba(23,20,15,0.10)]"
        >
          <svg width="28" height="19" viewBox="0 0 24 16">
            <BeeBody flutter={false} />
          </svg>
        </span>
        <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
          Let Worker Bee reply on its own
        </h1>
      </div>
      <p className="text-ink-2 text-[14px]">
        Questions it knows the answer to go out by themselves; anything unsure still waits for your
        OK.
      </p>
    </div>
  );
}
