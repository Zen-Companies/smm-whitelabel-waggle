/**
 * One-off cleanup for the CSV import consent fix (11 Dec): every brand's contacts tagged
 * "not-subscribed" that Zernio still has as subscribed get `isSubscribed: false`, so broadcasts
 * and sequences leave them out, as the import form promises. Tags are left as they are.
 *
 *   pnpm contacts:consent-cleanup            # dry run: counts per brand, changes nothing
 *   pnpm contacts:consent-cleanup --apply    # sets isSubscribed false on those contacts
 *
 * Safe to rerun: it only ever finds contacts still subscribed. Reads the brands from the Supabase
 * in .env.local (NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY) and calls Zernio with
 * ZERNIO_API_KEY (SOCIAL_PROVIDER_MODE=mock uses the in-process mock). Prints ids and counts
 * only, never a person's details (CLAUDE.md rule 10).
 */
import { createClient } from "@supabase/supabase-js";
import { unsubscribeNotSubscribedTagged } from "@/features/contacts/import-consent";
import { getSocialProvider } from "@/lib/social";

try {
  process.loadEnvFile(".env.local");
} catch {
  // No .env.local: use the environment as is.
}

async function main() {
  const apply = process.argv.includes("--apply");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data: tenants, error } = await db
    .from("tenants")
    .select("id, zernio_profile_id")
    .not("zernio_profile_id", "is", null);
  if (error) throw error;
  const social = getSocialProvider();
  console.log(`${apply ? "Applying" : "Dry run"} on ${url}: ${tenants.length} brands with a profile`);
  let found = 0;
  let updated = 0;
  let failed = 0;
  for (const t of tenants) {
    const profileId = t.zernio_profile_id as string;
    try {
      const r = await unsubscribeNotSubscribedTagged(social, { profileId, apply });
      found += r.found;
      updated += r.updated;
      failed += r.failed;
      if (r.found) console.log(`tenant ${t.id}: ${r.found} to fix, ${r.updated} fixed, ${r.failed} failed`);
    } catch (e) {
      failed += 1;
      console.error(`tenant ${t.id}: could not list contacts (${e instanceof Error ? e.message : "error"})`);
    }
  }
  console.log(`Done: ${found} found, ${updated} fixed, ${failed} failed.${apply ? "" : " Rerun with --apply to fix."}`);
  if (failed) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
