import "server-only";
import type { ServiceClient } from "@/lib/supabase/service";
import { emailsOf } from "@/lib/supabase/users";
import { assembleOwnerFacts, type OwnerFactRows, type OwnerFacts } from "./facts-assemble";

// Funnel drop-off alerts (4 Dec): the reads behind each recent sign-up's facts (service role).
// Every table is read in batches over the owners' ids, never once per owner; the pure part is
// facts-assemble.ts.

export { FUNNEL_IGNORED_ORG_IDS } from "./facts-assemble";
export type { OwnerFactRows, OwnerFacts } from "./facts-assemble";

const DEFAULT_LIMIT = 200;
const CHUNK = 150;
/** The Data API's max_rows (supabase/config.toml): a full page means there may be more. */
const PAGE = 1000;

type Read<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** `.in()` over many ids a chunk at a time, each chunk read page by page (rows ordered stably). */
async function inChunks<T>(
  ids: readonly string[],
  read: (chunk: string[], from: number, to: number) => Read<T>,
): Promise<T[]> {
  const unique = [...new Set(ids)];
  const out: T[] = [];
  for (let i = 0; i < unique.length; i += CHUNK) {
    const chunk = unique.slice(i, i + CHUNK);
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await read(chunk, from, from + PAGE - 1);
      if (error) throw new Error(`funnel-watch: reading failed: ${error.message}`);
      out.push(...(data ?? []));
      if ((data ?? []).length < PAGE) break;
    }
  }
  return out;
}

/** What the detectors need about each owner whose `signup_done` is at or after `since`. */
export async function loadOwnerFacts(
  db: ServiceClient,
  opts: { since: Date; limit?: number },
): Promise<OwnerFacts[]> {
  const { data: signups, error } = await db
    .from("journey_steps")
    .select("user_id, at")
    .eq("step", "signup_done")
    .gte("at", opts.since.toISOString())
    .order("at", { ascending: false })
    .limit(opts.limit ?? DEFAULT_LIMIT);
  if (error) throw new Error(`funnel-watch: reading sign-ups failed: ${error.message}`);
  if (!signups?.length) return [];
  const userIds = [...new Set(signups.map((s) => s.user_id))];

  const [steps, orgOwners, tenantOwners, signedUpEvents, staff, emails, ownerAudits] =
    await Promise.all([
      inChunks(userIds, (c, from, to) =>
        db
          .from("journey_steps")
          .select("user_id, step, at")
          .in("user_id", c)
          .order("id")
          .range(from, to),
      ),
      inChunks(userIds, (c, from, to) =>
        db
          .from("organization_members")
          .select("organization_id, user_id, created_at")
          .in("user_id", c)
          .eq("role", "owner")
          .order("organization_id")
          .range(from, to),
      ),
      inChunks(userIds, (c, from, to) =>
        db
          .from("tenant_members")
          .select("tenant_id, user_id, created_at")
          .in("user_id", c)
          .eq("role", "owner")
          .order("id")
          .range(from, to),
      ),
      inChunks(userIds, (c, from, to) =>
        db
          .from("crm_events")
          .select("user_id, details")
          .in("user_id", c)
          .eq("event", "signed_up")
          .order("id")
          .range(from, to),
      ),
      inChunks(userIds, (c, from, to) =>
        db
          .from("staff_members")
          .select("user_id")
          .in("user_id", c)
          .order("user_id")
          .range(from, to),
      ),
      emailsOf(db, userIds),
      // The owner's own actions (audit_log.actor is the user's id).
      inChunks(userIds, (c, from, to) =>
        db
          .from("audit_log")
          .select("tenant_id, actor, action, created_at")
          .in("actor", c)
          .order("id")
          .range(from, to),
      ),
    ]);

  const tenantColumns =
    "id, name, organization_id, setup_screen, setup_done_at, setup_passed_at, is_test, created_at, offboarded_at";
  const ownTenants = await inChunks(
    tenantOwners.map((t) => t.tenant_id),
    (c, from, to) =>
      db.from("tenants").select(tenantColumns).in("id", c).order("id").range(from, to),
  );
  // Their organizations: the ones they own, and the ones their own businesses belong to.
  const orgIds = [
    ...new Set([
      ...orgOwners.map((o) => o.organization_id),
      ...ownTenants.flatMap((t) => (t.organization_id ? [t.organization_id] : [])),
    ]),
  ];
  const [orgTenants, bills] = await Promise.all([
    inChunks(orgIds, (c, from, to) =>
      db.from("tenants").select(tenantColumns).in("organization_id", c).order("id").range(from, to),
    ),
    inChunks(orgIds, (c, from, to) =>
      db
        .from("org_billing")
        .select("organization_id, plan, status, pay_link_invoice, first_paid_at, updated_at")
        .in("organization_id", c)
        .order("organization_id")
        .range(from, to),
    ),
  ]);
  const tenants = [...new Map([...ownTenants, ...orgTenants].map((t) => [t.id, t])).values()];
  const tenantIds = tenants.map((t) => t.id);

  const [attempts, catchUps, expired] = await Promise.all([
    inChunks(tenantIds, (c, from, to) =>
      db
        .from("connect_attempts")
        .select("tenant_id, outcome, started_at, outcome_at")
        .in("tenant_id", c)
        .order("id")
        .range(from, to),
    ),
    inChunks(tenantIds, (c, from, to) =>
      db
        .from("catch_ups")
        .select("tenant_id, finished_at")
        .in("tenant_id", c)
        .order("id")
        .range(from, to),
    ),
    inChunks(tenantIds, (c, from, to) =>
      db
        .from("audit_log")
        .select("tenant_id, actor, action, created_at")
        .in("tenant_id", c)
        .eq("action", "billing.checkout_expired")
        .order("id")
        .range(from, to),
    ),
  ]);

  // Missed messages are counted only once a scan has finished, so only those businesses are read.
  const scanned = [
    ...new Set(catchUps.filter((c) => c.finished_at !== null).map((c) => c.tenant_id)),
  ];
  const missedMessages = await inChunks(scanned, (c, from, to) =>
    db.from("missed_messages").select("tenant_id").in("tenant_id", c).order("id").range(from, to),
  );

  const rows: OwnerFactRows = {
    signups,
    steps,
    orgOwners,
    tenantOwners,
    tenants,
    attempts,
    catchUps,
    missedMessages,
    bills,
    audits: [...ownerAudits, ...expired],
    signedUpEvents,
    staffUserIds: staff.map((s) => s.user_id),
    emails,
  };
  return assembleOwnerFacts(rows);
}
