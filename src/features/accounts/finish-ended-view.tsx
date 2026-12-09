import Link from "next/link";
import { Brand } from "@/components/app/brand";
import { Button, buttonVariants } from "@/components/ui/button";
import { signOut } from "@/features/tenants";
import { createServerSupabase } from "@/lib/supabase/server";
import type { FinishEnded } from "./connect-finish";

// "Finish on my computer" (approved 9 Dec): where a link that can't be used lands. Said in place
// on its own page, one way on (design.md §4: no toasts). Someone else signed in here is never
// switched silently: they sign out first, and the link still works after that.

const home = (
  <Link href="/connect" className={buttonVariants({ variant: "primary" })}>
    Go to Waggle
  </Link>
);

export async function FinishEndedView({ why }: { why: FinishEnded }) {
  if (why === "other-login") {
    const supabase = await createServerSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return (
      <section className="card flex w-full max-w-[480px] flex-col items-start gap-4 p-7">
        <Brand />
        <h1 className="font-display text-2xl font-semibold">This link is for another login</h1>
        <p className="text-ink-2">
          {user?.email ? <>You&apos;re signed in as {user.email}. </> : null}Sign out, then open the
          link again.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <form action={signOut}>
            <Button type="submit" variant="primary">
              Sign out
            </Button>
          </form>
          <Link href="/connect" className={buttonVariants({ variant: "quiet" })}>
            Go to Waggle
          </Link>
        </div>
      </section>
    );
  }
  return (
    <section className="card flex w-full max-w-[480px] flex-col items-start gap-4 p-7">
      <Brand />
      <h1 className="font-display text-2xl font-semibold">That link expired.</h1>
      {home}
    </section>
  );
}
