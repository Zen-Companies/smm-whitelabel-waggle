import Link from "next/link";
import { ExitLink } from "./exit-link";
import { redirect } from "next/navigation";
import { Check } from "lucide-react";
import { cn } from "cn";
import { connectAccount } from "@/features/accounts";
import { loadBilling, loadPlans, NEXT_POSTS_FROM, orgOnPaidPlan } from "@/features/billing";
import { getSocialProvider } from "@/lib/social";
import { getTenantFor } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { loadConnected } from "./first-post-data";
import { destinationNames } from "./first-post";
import { addMediaWords, scheduleTargets, whenWords } from "./next-posts";
import { loadSavedPosts } from "./next-posts-data";
import { scheduleSavedPosts } from "./next-posts-schedule";
import { PRIMARY, QUIET } from "./setup-frame";
import { NextAccountView } from "./next-account-view";

// Quiet accounts, part 3 (board approved 4 Dec): "You're on Solo", the END. Stripe's return from
// the free month started on the plan page from the saved posts lands here: the success page, plus
// the 3 posts scheduled as they paid. The scheduling runs here (the success path) once the stored
// bill is paid (the checkout's return stores it, BillingHost refreshes this page), and from the
// jobs route should the owner leave first; claimed per post, so never twice. Also "Schedule
// these" on a paid plan (step 5) lands here.

const onItsWay = (s: string | null) => s === "scheduled" || s === "queued" || s === "publishing";

/** "4 Jan" in the viewer's zone. */
function shortDay(iso: string, timeZone: string): string {
  const fmt = (tz: string) =>
    new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: tz });
  try {
    return fmt(timeZone);
  } catch {
    return fmt("UTC");
  }
}

export async function ScheduledView({
  fromCheckout,
  connect = null,
}: {
  fromCheckout: boolean;
  /** The platform Q8 named next (?connect=), suggested first on Q9. */
  connect?: string | null;
}) {
  const tenant = await getTenantFor("posts.write");
  if (!tenant) redirect("/today");
  const db = getServiceClient();
  const paid = await orgOnPaidPlan(db, tenant.organizationId);
  if (!paid) {
    return (
      <Shell>
        {fromCheckout ? (
          <p className="card flex items-center gap-2 p-4 text-[14px]" role="status">
            <span aria-hidden>🐝</span> Checking with Stripe… Your posts are scheduled as soon as
            your plan is confirmed.
          </p>
        ) : (
          <>
            <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
              Your posts are saved
            </h1>
            <p className="text-ink-2 m-0 text-[14px]">
              Start your free month and they go out on their own, at their times.
            </p>
            <div>
              <Link
                href={`/connect-more?from=${NEXT_POSTS_FROM}`}
                className={cn(PRIMARY, "no-underline")}
              >
                Start my free month
              </Link>
            </div>
          </>
        )}
      </Shell>
    );
  }
  const run = await scheduleSavedPosts(
    { db, social: getSocialProvider },
    { tenantId: tenant.id, organizationId: tenant.organizationId, actor: tenant.userId },
  );
  const [posts, accounts, bill, plans, zone] = await Promise.all([
    loadSavedPosts(db, tenant.id),
    loadConnected(db, tenant.id),
    loadBilling(db, tenant.organizationId),
    loadPlans(db),
    viewerTimeZone(),
  ]);
  const scheduled = posts.filter((p) => p.claim === "schedule" && onItsWay(p.postStatus));
  const platforms = new Set(accounts.map((a) => a.platform));
  const planName =
    bill?.plan && bill.plan in plans ? plans[bill.plan as keyof typeof plans].name : "your plan";
  const trialEnd = bill?.status === "trialing" ? bill.trial_ends_at : null;
  // Onboarding fix 2: where words alone went (Facebook, LinkedIn…); Instagram-only or TikTok-only
  // owners add a photo or video to each and post them from What's waiting.
  const scheduledOn = destinationNames(scheduleTargets(accounts, false).map((a) => a.platform));
  const needsMedia = addMediaWords([...platforms]);
  const notes = (
    <>
      {run.failed > 0 && (
        <p className="border-danger/30 bg-danger-soft m-0 rounded-xl border px-3 py-2.5 text-[13.5px]">
          {run.failed === 1 ? "One post" : `${run.failed} posts`} couldn’t be scheduled. They’re
          saved in <Link href="/setup/waiting">What’s waiting</Link>, ready to post.
        </p>
      )}
      {needsMedia && (
        <p className="text-ink-2 m-0 text-[14px]">
          {needsMedia.short} They’re in <Link href="/setup/waiting">What’s waiting</Link>.
        </p>
      )}
    </>
  );
  // Combined onboarding, part 3 (approved 5 Dec): Walter's Q9 after the free month's card,
  // "Your free month has started" + our "Your 3 posts are scheduled" + Connect your next account
  // (part 2's 9b), whose Connect comes back to the waggle dance, then Today.
  if (trialEnd) {
    return (
      <main className="mx-auto flex min-h-[calc(100dvh-64px)] w-full max-w-[640px] flex-col px-4 py-5 md:py-8">
        <NextAccountView
          connect={connect}
          fromCheckout
          posts={
            <>
              {scheduled.length > 0 && (
                <section
                  className="card flex flex-col gap-2 p-4"
                  aria-label={`Scheduled on ${scheduledOn || "Facebook"}`}
                >
                  <div className="flex flex-col">
                    <h2 className="font-display text-[17px] font-semibold">
                      Your {scheduled.length === 1 ? "post is" : `${scheduled.length} posts are`}{" "}
                      scheduled
                    </h2>
                    <span className="text-ink-2 text-[13px]">On {scheduledOn || "Facebook"}</span>
                  </div>
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[14px]">
                    {scheduled.map((p) => (
                      <li key={p.id} className="flex items-start gap-2">
                        <span
                          aria-hidden
                          className="text-success w-4 shrink-0 text-center font-extrabold"
                        >
                          ✓
                        </span>
                        <span>
                          <b className="font-semibold">{whenWords(p)}</b>{" "}
                          <span className="text-ink-2">· {p.title}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  {!platforms.has("instagram") && (
                    <span className="text-ink-2 text-[13px]">
                      Connect Instagram and your next posts go there too.
                    </span>
                  )}
                </section>
              )}
              {notes}
            </>
          }
        />
      </main>
    );
  }
  return (
    <Shell>
      <span
        aria-hidden
        className="bg-success text-surface inline-flex size-11 items-center justify-center rounded-full"
      >
        <Check className="size-6" strokeWidth={3} />
      </span>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
          {fromCheckout ? `You’re on ${planName}` : "Your posts are scheduled"}
        </h1>
        {trialEnd && (
          <p className="text-ink-2 m-0 text-[14px]">
            Your free month has started. First charge on {shortDay(trialEnd, zone)}
            <span className="hidden sm:inline">, and we’ll email you 3 days before</span>.
          </p>
        )}
      </div>
      {scheduled.length > 0 && (
        <section
          className="card flex flex-col gap-2 p-4"
          aria-label={`Scheduled on ${scheduledOn || "Facebook"}`}
        >
          <h2 className="text-[14px] font-semibold">Scheduled on {scheduledOn || "Facebook"}</h2>
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[14px]">
            {scheduled.map((p) => (
              <li key={p.id} className="flex items-start gap-2">
                <span aria-hidden className="text-success w-4 shrink-0 text-center font-extrabold">
                  ✓
                </span>
                <span>
                  <b className="font-semibold">
                    <span className="hidden sm:inline">{whenWords(p)}</span>
                    <span className="sm:hidden">{whenWords(p, false)}</span>
                  </b>{" "}
                  <span className="text-ink-2">· {p.title}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {notes}
      {!platforms.has("instagram") ? (
        <>
          <p className="m-0 text-[14px]">Connect Instagram and your next posts go there too.</p>
          <div className="flex flex-wrap items-center gap-3">
            {/* Real ways out (onboarding P5, 11 Dec), not plain links the gate sent back. */}
            <ExitLink how="go_home" to="/today" className={cn(QUIET, "no-underline")}>
              <span className="hidden sm:inline">Go to Today</span>
              <span className="sm:hidden">Today</span>
            </ExitLink>
            <form action={connectAccount}>
              <input type="hidden" name="platform" value="instagram" />
              <input type="hidden" name="back" value="/today" />
              <button type="submit" className={PRIMARY}>
                Connect Instagram
              </button>
            </form>
          </div>
        </>
      ) : (
        <div>
          <ExitLink how="go_home" to="/today" className={cn(PRIMARY, "no-underline")}>
            Go to Today
          </ExitLink>
        </div>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-[560px] flex-col gap-4 px-4 pt-8 pb-16">
      {children}
    </main>
  );
}
