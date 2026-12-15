import "server-only";
import { cookies, headers } from "next/headers";
import * as Sentry from "@sentry/nextjs";
import { OPT_OUT_COOKIE } from "@/features/ad-tracking";
import { UTM_COOKIE } from "@/lib/crm";
import { ARRIVAL_COOKIE, savedArrival, signupSourceRow } from "@/lib/signup-source";
import type { ServiceClient } from "@/lib/supabase/service";

/**
 * Stores where a new login came from, once: a second write for the same login is ignored. Never
 * throws and never stops a sign-up: a failure goes to Sentry with the id only.
 */
export async function recordSignupSource(db: ServiceClient, userId: string): Promise<void> {
  try {
    const [jar, h] = await Promise.all([cookies(), headers()]);
    const row = signupSourceRow(
      userId,
      savedArrival(jar.get(ARRIVAL_COOKIE)?.value, jar.get(UTM_COOKIE)?.value),
      h.get("sec-gpc")?.trim() === "1" || jar.get(OPT_OUT_COOKIE)?.value === "1",
    );
    const { error } = await db
      .from("signup_sources")
      .upsert(row, { onConflict: "user_id", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  } catch (e) {
    Sentry.captureException(e, { extra: { area: "signup-source", userId } });
  }
}
