import { redirect } from "next/navigation";
import { Suspense } from "react";
import {
  backPlatform,
  backSucceeded,
  ConnectBackView,
  connectionLabel,
  forwardHref,
  recordReturnVia,
  signedInVia,
} from "@/features/accounts";
import { peekSignInHandoff } from "@/features/tenants";
import { createServerSupabase } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";

export const metadata = { title: "Connected" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Board "Back from Instagram on a phone" (approved 14 Dec): where Instagram, Facebook and TikTok
 * send the sign-in back. Signed in (the same browser, or Safari after the switch): straight on to
 * the real return address, as before. Signed out (the platform app's own browser): it says the
 * platform is connected and gets the owner back to Waggle (ConnectBackView). Works signed out, so
 * it sits outside the app's layouts. Which way it went is saved on the connect try.
 */
async function Body({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const forward = forwardHref(params);
  const platform = backPlatform(params);
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getUser();
  if (data.user) {
    await recordReturnVia(getServiceClient(), {
      userId: data.user.id,
      platform,
      via: signedInVia(params),
    });
    redirect(forward);
  }
  const ok = backSucceeded(params);
  const token = first(params.k);
  // Shown signed out: saved on the try when the one-time sign-in says whose it is.
  const db = getServiceClient();
  const link = await peekSignInHandoff(db, token, new Date(), "connect_back").catch(() => null);
  if (link) await recordReturnVia(db, { userId: link.userId, platform, via: "signed_out" });
  // Back to Waggle: the one-time sign-in when there is one and it worked; else the return
  // address itself (signed out, it asks to sign in, as today).
  const next =
    ok && token
      ? `/auth/connect-back?${new URLSearchParams({ k: token, to: forward }).toString()}`
      : forward;
  return (
    <ConnectBackView
      label={connectionLabel(platform)}
      ok={ok}
      message={first(params.error_message)?.slice(0, 300) ?? null}
      next={next}
    />
  );
}

export default function ConnectBackPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="bg-page flex min-h-dvh items-start justify-center px-4 py-16">
      <Suspense fallback={<div className="card h-56 w-full max-w-[480px]" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
