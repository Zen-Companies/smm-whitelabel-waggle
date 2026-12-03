import "server-only";
import * as Sentry from "@sentry/nextjs";
import { POST_MIN_REMAINING_MS } from "./delivery";
import { DROP_OFF_KINDS, type DropOffKind } from "./detect";
import { loadOwnerFacts } from "./facts";
import { isInternalOwner, type OwnerFacts } from "./facts-assemble";
import { emailsOf } from "@/lib/supabase/users";
import type { FunnelSweepDeps } from "./sweep";

// Funnel drop-off alerts (4 Dec): Jason's daily summary, a Roam DM at 09:00 America/New_York about
// the previous New York calendar day. Counts only, never message text (rule 10).

export interface DayCounts {
  signups: number;
  connected: number;
  setupDone: number;
  checkoutOpened: number;
  paid: number;
  dropOffs: Partial<Record<DropOffKind, number>>;
  wentQuiet: number;
  topSource: { name: string; count: number } | null;
  offerOk: boolean | null;
}

const TZ = "America/New_York";
const SUMMARY_DAY = "summary_day";
const SUMMARY_HOUR = 9;
const DAY_MS = 24 * 60 * 60_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const nyFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  hourCycle: "h23",
});

function nyParts(at: Date): { y: number; m: number; d: number; hour: number } {
  const p = Object.fromEntries(nyFormat.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return { y: p.year, m: p.month, d: p.day, hour: p.hour };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The instant a New York calendar day starts (midnight is never skipped by DST there). */
function nyMidnight(y: number, m: number, d: number): Date {
  for (const offset of [4, 5]) {
    const at = new Date(Date.UTC(y, m - 1, d, offset));
    const p = nyParts(at);
    if (p.hour === 0 && p.d === d) return at;
  }
  throw new Error("funnel-watch: no New York midnight found");
}

/** Due once per New York calendar day, from 09:00. `day` is that New York date (YYYY-MM-DD). */
export function summaryDue(now: Date, lastSentDay: string | null): { due: boolean; day: string } {
  const p = nyParts(now);
  const day = `${p.y}-${pad(p.m)}-${pad(p.d)}`;
  return { due: p.hour >= SUMMARY_HOUR && lastSentDay !== day, day };
}

/** Yesterday in New York, relative to the New York date `day` (YYYY-MM-DD): its bounds and "2 Dec". */
export function yesterdayOf(day: string): { start: Date; end: Date; label: string } {
  const [y, m, d] = day.split("-").map(Number);
  const prev = new Date(Date.UTC(y, m - 1, d - 1));
  const py = prev.getUTCFullYear();
  const pm = prev.getUTCMonth() + 1;
  const pd = prev.getUTCDate();
  return {
    start: nyMidnight(py, pm, pd),
    end: nyMidnight(y, m, d),
    label: `${pd} ${MONTHS[pm - 1]}`,
  };
}

const KIND_LABEL: Record<DropOffKind, string> = {
  never_connected: "never connected",
  empty_scan: "empty scan",
  quit_setup: "quit setup",
  left_checkout: "left checkout",
  trial_cancelled: "cancelled",
  first_charge_failed: "charge failed",
};

export function formatSummary(day: string, c: DayCounts): string {
  const drops = [
    ...DROP_OFF_KINDS.map((k) => `${KIND_LABEL[k]} ${c.dropOffs[k] ?? 0}`),
    `went quiet ${c.wentQuiet}`,
  ].join(", ");
  const top = c.topSource ? `${c.topSource.name} (${c.topSource.count})` : "none";
  const lines = [
    `Waggle yesterday (${day})`,
    `Sign-ups ${c.signups} · connected ${c.connected} · finished setup ${c.setupDone} · opened checkout ${c.checkoutOpened} · paid ${c.paid}`,
    `Drop-offs: ${drops}`,
    `Top source: ${top}`,
  ];
  if (c.offerOk !== null) {
    lines.push(c.offerOk ? "Offer: site and app match ✓" : "Offer: site and app don't match ✗");
  }
  return lines.join("\n");
}

/**
 * Counts for the owners who signed up in [dayStart, dayEnd): how far that day's sign-ups got
 * (facts carry no time for setup, so the funnel numbers are one cohort). Internal owners are left out.
 */
export function countDay(
  facts: readonly OwnerFacts[],
  dayStart: Date,
  dayEnd: Date,
  extra: {
    paid: number;
    wentQuiet: number;
    offerOk: boolean | null;
    dropOffs: Partial<Record<DropOffKind, number>>;
  },
): DayCounts {
  const cohort = facts.filter((f) => {
    const at = Date.parse(f.signedUpAt);
    return !f.isInternal && at >= dayStart.getTime() && at < dayEnd.getTime();
  });
  const sources = new Map<string, number>();
  for (const f of cohort) {
    if (!f.source?.utmSource) continue;
    const name = [f.source.utmSource, f.source.utmContent].filter(Boolean).join(" ");
    sources.set(name, (sources.get(name) ?? 0) + 1);
  }
  let topSource: DayCounts["topSource"] = null;
  for (const [name, count] of sources) {
    if (!topSource || count > topSource.count) topSource = { name, count };
  }
  return {
    signups: cohort.length,
    connected: cohort.filter((f) => f.connectedAt !== null).length,
    setupDone: cohort.filter((f) => f.setupDone).length,
    checkoutOpened: cohort.filter((f) => f.checkoutOpenedAt !== null).length,
    paid: extra.paid,
    dropOffs: extra.dropOffs,
    wentQuiet: extra.wentQuiet,
    topSource,
    offerOk: extra.offerOk,
  };
}

async function readState(db: FunnelSweepDeps["db"], key: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await db.from("funnel_watch_state").select("value").eq("key", key).maybeSingle();
  if (error) throw new Error(`funnel-watch: reading ${key} failed: ${error.message}`);
  const v = data?.value;
  return v && typeof v === "object" && !Array.isArray(v) ? v : null;
}

interface RealEventInput {
  /** Organizations that paid for the first time in the day. */
  paidOrgIds: readonly string[];
  /** organization_members with role owner, for those organizations. */
  orgOwners: readonly { organization_id: string; user_id: string }[];
  /** crm_events `inactive` rows of the day. */
  quiet: readonly { user_id: string; organization_id: string | null }[];
  staffUserIds: ReadonlySet<string>;
  /** Organizations with a test business. */
  testOrgIds: ReadonlySet<string>;
  emails: ReadonlyMap<string, string>;
}

/** Paid and went-quiet counts for real owners only (same rule as the detectors, `isInternalOwner`). */
export function countRealEvents(i: RealEventInput): { paid: number; wentQuiet: number } {
  const internal = (userId: string, organizationId: string | null) =>
    isInternalOwner({
      isStaff: i.staffUserIds.has(userId),
      email: i.emails.get(userId) ?? "",
      organizationId,
      hasTestTenant: organizationId !== null && i.testOrgIds.has(organizationId),
    });
  const paid = i.paidOrgIds.filter((orgId) => {
    const owners = i.orgOwners.filter((o) => o.organization_id === orgId);
    if (owners.length === 0) return !internal("", orgId);
    return !owners.some((o) => internal(o.user_id, orgId));
  }).length;
  return { paid, wentQuiet: i.quiet.filter((q) => !internal(q.user_id, q.organization_id)).length };
}

async function loadExtras(db: FunnelSweepDeps["db"], start: Date, end: Date) {
  const range = [start.toISOString(), end.toISOString()] as const;
  const fail = (what: string, e: { message: string }) =>
    new Error(`funnel-watch: reading ${what} failed: ${e.message}`);

  const [alerts, bills, quiet, staff, testTenants] = await Promise.all([
    db.from("funnel_alerts").select("kind").gte("created_at", range[0]).lt("created_at", range[1]),
    db
      .from("org_billing")
      .select("organization_id")
      .gte("first_paid_at", range[0])
      .lt("first_paid_at", range[1]),
    db
      .from("crm_events")
      .select("user_id, organization_id")
      .eq("event", "inactive")
      .gte("created_at", range[0])
      .lt("created_at", range[1]),
    db.from("staff_members").select("user_id"),
    db.from("tenants").select("organization_id").eq("is_test", true).not("organization_id", "is", null),
  ]);
  if (alerts.error) throw fail("alerts", alerts.error);
  if (bills.error) throw fail("payments", bills.error);
  if (quiet.error) throw fail("inactive events", quiet.error);
  if (staff.error) throw fail("staff", staff.error);
  if (testTenants.error) throw fail("test tenants", testTenants.error);

  const paidOrgIds = (bills.data ?? []).map((b) => b.organization_id);
  const owners = paidOrgIds.length
    ? await db
        .from("organization_members")
        .select("organization_id, user_id")
        .in("organization_id", paidOrgIds)
        .eq("role", "owner")
    : { data: [], error: null };
  if (owners.error) throw fail("owners", owners.error);
  const orgOwners = owners.data ?? [];
  const quietRows = quiet.data ?? [];
  const emails = await emailsOf(db, [
    ...new Set([...orgOwners.map((o) => o.user_id), ...quietRows.map((q) => q.user_id)]),
  ]);

  const dropOffs: Partial<Record<DropOffKind, number>> = {};
  for (const a of alerts.data ?? []) {
    const k = (DROP_OFF_KINDS as readonly string[]).find((x) => x === a.kind) as DropOffKind | undefined;
    if (k) dropOffs[k] = (dropOffs[k] ?? 0) + 1;
  }
  return {
    dropOffs,
    ...countRealEvents({
      paidOrgIds,
      orgOwners,
      quiet: quietRows,
      staffUserIds: new Set((staff.data ?? []).map((s) => s.user_id)),
      testOrgIds: new Set(
        (testTenants.data ?? []).flatMap((t) => (t.organization_id ? [t.organization_id] : [])),
      ),
      emails,
    }),
  };
}

/**
 * Posts yesterday's numbers to Jason once per New York day. summary_day is written first, so a
 * failed write can never double-post; a failed post loses that day's summary (logged, no text).
 */
export async function sendDailySummary(
  deps: FunnelSweepDeps & { jasonUserId: string },
): Promise<"sent" | "not_due" | "off" | "failed" | "deferred"> {
  const { db, roam } = deps;
  if (roam === null) return "off";
  const now = deps.now ?? new Date();

  const last = await readState(db, SUMMARY_DAY);
  const { due, day } = summaryDue(now, typeof last?.day === "string" ? last.day : null);
  if (!due) return "not_due";

  const { start, end, label } = yesterdayOf(day);
  const [facts, extras, offer] = await Promise.all([
    loadOwnerFacts(db, { since: new Date(start.getTime() - DAY_MS) }),
    loadExtras(db, start, end),
    readState(db, "offer"),
  ]);
  const offerOk = offer?.status === "ok" ? true : offer?.status === "drift" ? false : null;
  const text = formatSummary(label, countDay(facts, start, end, { ...extras, offerOk }));

  // The reads ran long: summary_day stays unwritten, so the next minute tries again.
  if ((deps.remainingMs?.() ?? Infinity) < POST_MIN_REMAINING_MS) return "deferred";

  const { error } = await db
    .from("funnel_watch_state")
    .upsert({ key: SUMMARY_DAY, value: { day }, updated_at: now.toISOString() });
  if (error) throw new Error(`funnel-watch: writing ${SUMMARY_DAY} failed: ${error.message}`);

  try {
    await roam.post({ userIds: [deps.jasonUserId] }, text, `summary:${day}`);
  } catch (e) {
    Sentry.captureMessage("funnel summary: post failed", {
      level: "warning",
      extra: { day, status: e instanceof Error ? e.message.slice(0, 300) : "unknown error" },
    });
    return "failed";
  }
  return "sent";
}
