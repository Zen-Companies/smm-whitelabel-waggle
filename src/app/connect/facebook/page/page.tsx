import * as Sentry from "@sentry/nextjs";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Brand } from "@/components/app/brand";
import { buttonVariants } from "@/components/ui/button";
import {
  connectAccount,
  connectErrorHref,
  contextOf,
  DEFAULT_RETURN,
  FacebookPagePicker,
  loadPickerPages,
  pickDecision,
  pickErrorHref,
  readPick,
  type PickerPage,
} from "@/features/accounts";
import { getTenantFor } from "@/features/tenants";
import { getServiceClient } from "@/lib/supabase/service";

export const metadata = { title: "Pick your Facebook Page" };

// "Which Page is <business>?" (board "One Facebook Page per business", step 1, approved 8 Dec).
// The sign-in comes from /connect/facebook/return through an encrypted cookie; this page only
// lists and shows (the one-Page case was connected there). "Connect this Page" is a Server Action.

const LINK =
  "text-honey-text inline-flex min-h-11 cursor-pointer items-center font-semibold underline underline-offset-4 hover:text-ink";

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main className="bg-page flex min-h-dvh items-start justify-center px-4 py-10 sm:py-16">
      <div className="card flex w-full max-w-[520px] flex-col items-start gap-4 p-5 sm:p-7">
        <Brand />
        {children}
      </div>
    </main>
  );
}

function Title({ business }: { business: string }) {
  return (
    <>
      <h1 className="font-display text-2xl font-semibold">Which Page is {business}?</h1>
      <p className="text-ink-2">
        Waggle answers on one Facebook Page for each business. For another Page, add another
        business.
      </p>
    </>
  );
}

/** Starts the Facebook connect again: Facebook's own screen, where Pages are allowed. */
function Restart({ back, children }: { back: string; children: string }) {
  return (
    <form action={connectAccount} className="contents">
      <input type="hidden" name="platform" value="facebook" />
      <input type="hidden" name="back" value={back} />
      <button type="submit" className={LINK}>
        {children}
      </button>
    </form>
  );
}

async function Body() {
  const tenant = await getTenantFor("accounts.manage");
  if (!tenant) redirect(connectErrorHref(DEFAULT_RETURN, "not_allowed", "facebook"));
  const pick = await readPick(tenant.id);
  if (!pick) {
    return (
      <>
        <Title business={tenant.name} />
        <div role="alert" className="text-danger text-sm">
          That link expired. <Restart back={DEFAULT_RETURN}>Connect Facebook again</Restart>
        </div>
        <Link href={DEFAULT_RETURN} className={buttonVariants({ variant: "quiet" })}>
          Back
        </Link>
      </>
    );
  }
  const ctx = contextOf(pick);
  let pages: PickerPage[] | null = null;
  try {
    pages = (await loadPickerPages({ db: getServiceClient() }, tenant, pick)).pages;
  } catch (error) {
    Sentry.captureException(error, { extra: { tenantId: tenant.id, platform: "facebook" } });
  }
  if (!pages) {
    return (
      <>
        <Title business={tenant.name} />
        <div role="alert" className="text-danger text-sm">
          Couldn&apos;t connect Facebook. Please try again.{" "}
          <Restart back={ctx.origin}>Try again</Restart>
        </div>
        <Link href={ctx.origin} className={buttonVariants({ variant: "quiet" })}>
          Back
        </Link>
      </>
    );
  }
  const decision = pickDecision(pages);
  // No Page: today's "Facebook didn't share a Page", where the connect started.
  if (decision.kind === "none") redirect(pickErrorHref(ctx, "no_facebook_pages", pick));
  return (
    <>
      <Title business={tenant.name} />
      <FacebookPagePicker
        pages={pages}
        preselected={decision.kind === "auto" ? decision.pageId : decision.preselected}
        backHref={ctx.origin}
        restartBack={ctx.origin}
        restart={connectAccount}
      />
    </>
  );
}

export default function FacebookPagePickerPage() {
  return (
    <Frame>
      <Suspense fallback={<div className="h-64 w-full" />}>
        <Body />
      </Suspense>
    </Frame>
  );
}
