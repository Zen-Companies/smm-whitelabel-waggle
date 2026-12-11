import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Brand } from "@/components/app/brand";
import { hasBusiness, loadUserPhone, phoneNext, PhoneScreenForm } from "@/features/account";
import { Feedback, HelpButton } from "@/features/feedback";
import { signOut } from "@/features/tenants";
import { getCurrentUser } from "@/lib/supabase/server";
import { recordScreen } from "@/lib/journey";
import { getServiceClient } from "@/lib/supabase/service";

export const metadata = { title: "Protect your account" };

/** The same header links as setup's (Need help?, Sign out): 44px targets. */
const HEADER_LINK =
  "text-ink-2 hover:text-ink inline-flex min-h-11 shrink-0 cursor-pointer items-center px-2 text-sm font-medium no-underline";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Step 2, Mobile number (Walter's Phone screen, combined onboarding approved 5 Dec): every new
 * sign-up gives it here, after sign up and before Connect (the layouts send them; email sign-ups
 * too since 5 Dec). Outside the app's layouts (never gated).
 */
async function Body({ searchParams }: { searchParams: SearchParams }) {
  const [user, params] = await Promise.all([getCurrentUser(), searchParams]);
  // No business yet: Connect, not an app page that would bounce there (onboarding audit, 10 Dec).
  const next = phoneNext(params.next, await hasBusiness(getServiceClient(), user.id));
  if (await loadUserPhone(getServiceClient(), user.id)) redirect(next);
  // Whether the phone screen was seen, and (with the next step) whether it was left (audit, 3 Dec).
  await recordScreen(getServiceClient(), { userId: user.id, screen: "phone" });
  const full =
    typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "";
  // The "Signed up with Google?" note is only for Google sign-ups (HIG pass, 7 Dec).
  const viaGoogle =
    user.app_metadata?.provider === "google" ||
    (Array.isArray(user.app_metadata?.providers) && user.app_metadata.providers.includes("google"));
  return (
    <PhoneScreenForm
      firstName={full.trim().split(/\s+/)[0] ?? ""}
      next={next}
      viaGoogle={viaGoogle}
    />
  );
}

export default function PhonePage(props: { searchParams: SearchParams }) {
  return (
    <div className="bg-page flex min-h-dvh flex-col">
      <header className="border-line bg-surface border-b">
        <div className="mx-auto flex min-h-14 max-w-[1240px] items-center justify-between px-4 md:px-8">
          <Brand />
          <div className="-mr-2 flex shrink-0 items-center gap-1 sm:gap-2">
            <HelpButton className={HEADER_LINK}>Need help?</HelpButton>
            {/* A quiet way out, like Connect's (owner, 10 Dec). The number stays required: no Skip. */}
            <form action={signOut}>
              <button type="submit" className={HEADER_LINK}>
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-[460px] flex-1 flex-col px-4 pt-8 md:flex-none md:pt-12">
        <Suspense fallback={null}>
          <Body searchParams={props.searchParams} />
        </Suspense>
      </main>
      <Suspense fallback={null}>
        <Feedback orgId={null} tenantId={null} hideOnPhone />
      </Suspense>
    </div>
  );
}
