import Link from "next/link";
import { PRIMARY } from "./setup-frame";

/**
 * Quiet accounts: "Write my first post" lands here until step 2 of the quiet flow is built (part 2
 * of the board approved 4 Dec). Only reachable with QUIET_PATH_ENABLED on.
 */
export function FirstPostSoon() {
  return (
    <main className="mx-auto flex w-full max-w-[640px] flex-col gap-4 px-4 pt-8 pb-16">
      <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
        Your first post
      </h1>
      <p className="text-ink-2 text-[14px]">
        Writing your first post with Waggle is coming next. Nothing is lost: your read and your
        answers are saved.
      </p>
      <div>
        <Link href="/setup" className={`${PRIMARY} no-underline`}>
          Back to setup
        </Link>
      </div>
    </main>
  );
}
