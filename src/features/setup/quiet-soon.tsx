import Link from "next/link";
import { PRIMARY } from "./setup-frame";

/**
 * Quiet accounts: the screens after the first post that part 3 builds ("Plan my next posts" and
 * "Done for now"). Only reachable with QUIET_PATH_ENABLED on.
 */
export function QuietSoon({ title, line }: { title: string; line: string }) {
  return (
    <main className="mx-auto flex w-full max-w-[640px] flex-col gap-4 px-4 pt-8 pb-16">
      <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
        {title}
      </h1>
      <p className="text-ink-2 text-[14px]">{line}</p>
      <div>
        <Link href="/catch-up" className={`${PRIMARY} no-underline`}>
          See what’s waiting
        </Link>
      </div>
    </main>
  );
}
