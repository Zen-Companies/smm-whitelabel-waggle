import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Brand } from "@/components/app/brand";
import { loadUserPhone, PhoneScreenForm } from "@/features/account";
import { getCurrentUser } from "@/lib/supabase/server";
import { recordScreen } from "@/lib/journey";
import { getServiceClient } from "@/lib/supabase/service";

export const metadata = { title: "Your mobile number" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * After Google sign-up (board "Mobile number and SMS consent", approved 2 Dec): Google gives no
 * number, so new sign-ups give it here before Connect. Outside the app's layouts (never gated).
 */
async function Body({ searchParams }: { searchParams: SearchParams }) {
  const [user, params] = await Promise.all([getCurrentUser(), searchParams]);
  const raw = typeof params.next === "string" ? params.next : "/connect";
  const next =
    raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/phone") ? raw : "/connect";
  if (await loadUserPhone(getServiceClient(), user.id)) redirect(next);
  // Whether the phone screen was seen, and (with the next step) whether it was left (audit, 3 Dec).
  await recordScreen(getServiceClient(), { userId: user.id, screen: "phone" });
  const full =
    typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "";
  return <PhoneScreenForm firstName={full.trim().split(/\s+/)[0] ?? ""} next={next} />;
}

export default function PhonePage(props: { searchParams: SearchParams }) {
  return (
    <div className="bg-page flex min-h-dvh flex-col">
      <header className="border-line bg-surface border-b">
        <div className="mx-auto flex min-h-14 max-w-[1240px] items-center px-4 md:px-8">
          <Brand />
        </div>
      </header>
      <main className="mx-auto w-full max-w-[460px] px-4 py-10">
        <Suspense fallback={null}>
          <Body searchParams={props.searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
