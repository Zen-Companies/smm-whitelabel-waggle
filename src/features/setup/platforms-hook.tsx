import { isPlatformId, platformLabel } from "@/lib/social/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { Combs } from "./combs";
import { loadMorePlaces } from "./missed-view";

// The top of the plan picker before the card (board "The Free flow, screen by screen", screen 8,
// approved 2 Dec): it never names their plan. "Connect TikTok and more" when a chip brought them,
// and "You're using 1 of 14 platforms" with a honeycomb cell per platform.

/** Pure: "You're using 1 of 14 platforms". */
export function usingLine(using: number, of: number): string {
  return `You’re using ${using} of ${of} platform${of === 1 ? "" : "s"}`;
}

export async function PlatformsHook({
  tenantId,
  connect,
}: {
  tenantId: string;
  connect: unknown;
}) {
  const places = await loadMorePlaces(getServiceClient(), tenantId);
  const one = Array.isArray(connect) ? connect[0] : connect;
  const platform = typeof one === "string" && isPlatformId(one) ? one : null;
  const using = places.using;
  const of = using + places.more.length;
  return (
    <div className="flex flex-col gap-1.5">
      <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
        {platform ? `Connect ${platformLabel(platform)} and more` : "Add more platforms"}
      </h1>
      <p className="text-ink-2 flex flex-wrap items-center gap-2.5 text-[14px]">
        <b className="text-ink font-semibold">{usingLine(using, of)}</b>
        <Combs on={using} of={of} size={14} max={20} />
      </p>
    </div>
  );
}
