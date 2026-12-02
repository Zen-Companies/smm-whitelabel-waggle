import { cookies } from "next/headers";
import { isPlatformId, platformLabel } from "@/lib/social/platforms";
import { connectAccount } from "./actions";

// Free is back (board "The whole Free flow", approved 1 Dec, section F): a + chip on What's waiting
// opens /plan?connect=tiktok. The proxy keeps the platform in a cookie through Stripe; back with
// the plan started, this box connects that platform in one tap.

export const CONNECT_AFTER_COOKIE = "waggle_connect_after";

/** Pure: a platform someone can connect, from a query value or cookie, else null. */
export function connectAfterPlatform(v: unknown): string | null {
  const one = Array.isArray(v) ? v[0] : v;
  return typeof one === "string" && isPlatformId(one) ? one : null;
}

const PRIMARY =
  "bg-honey hover:bg-honey-hover inline-flex min-h-11 items-center justify-center rounded-xl px-4 text-sm font-semibold text-[#17140F]";

export async function ConnectAfterPlan({ connect, done }: { connect: unknown; done: boolean }) {
  if (!done) {
    const platform = connectAfterPlatform(connect);
    if (!platform) return null;
    return (
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
          Connect {platformLabel(platform)} and more
        </h1>
        <p className="text-ink-2 text-[14px]">Free covers 1 account. Pick a plan to add more.</p>
      </div>
    );
  }
  const platform = connectAfterPlatform((await cookies()).get(CONNECT_AFTER_COOKIE)?.value);
  if (!platform) return null;
  const label = platformLabel(platform);
  return (
    <div className="border-success/30 bg-success-soft flex flex-wrap items-center gap-3 rounded-2xl border p-4">
      <span className="flex min-w-[200px] flex-1 flex-col">
        <b className="text-success font-semibold">Your plan started.</b>
        <span className="text-ink-2 text-sm">Now connect {label} so Waggle checks it too.</span>
      </span>
      <form action={connectAccount}>
        <input type="hidden" name="platform" value={platform} />
        <input type="hidden" name="back" value="/today" />
        <button type="submit" className={PRIMARY}>
          Connect {label}
        </button>
      </form>
    </div>
  );
}
