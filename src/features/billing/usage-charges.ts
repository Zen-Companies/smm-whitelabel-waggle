import "server-only";
import * as Sentry from "@sentry/nextjs";
import type Stripe from "stripe";
import type { SocialProvider } from "@/lib/social/types";
import type { getServiceClient } from "@/lib/supabase/service";
import { auditOrg } from "./billing-store";
import { isFreeCodeSubscription } from "./free-code";
import { usageLineText, usageParts, type UsagePart } from "./usage-at-cost";
import {
  addMonths,
  chargeDays,
  dayOf,
  lastChargeDay,
  latestYearlyMonth,
  waitsForMore,
  type Day,
  type UsageKind,
} from "./usage-windows";

type ServiceClient = ReturnType<typeof getServiceClient>;

const iso = (s: number) => new Date(s * 1000).toISOString();

/**
 * From the Stripe webhook (database only, rule 3): a renewal invoice in draft, a trial that
 * ended without one, or a paid plan that ended (T89 A1) gets a row; so does each finished month
 * of a yearly plan (A3, `queueYearlyMonths`). The jobs route adds the usage at cost.
 */
export async function queueUsageCharge(
  db: ServiceClient,
  orgId: string,
  input:
    | { kind: "invoice"; invoiceId: string; start: number; end: number }
    | { kind: "trial_end" | "final" | "monthly"; start: number; end: number },
): Promise<string> {
  const { error } = await db.from("usage_charges").upsert(
    {
      organization_id: orgId,
      kind: input.kind,
      stripe_invoice_id: input.kind === "invoice" ? input.invoiceId : null,
      period_start: iso(input.start),
      period_end: iso(input.end),
    },
    { onConflict: "organization_id,kind,period_start", ignoreDuplicates: true },
  );
  if (error) throw new Error(`billing: queueing usage at cost failed: ${error.message}`);
  return `usage at cost queued (${input.kind})`;
}

/** The invoice description when usage at cost is charged on its own invoice. */
const OWN_INVOICE: Record<string, string> = {
  trial_end: "Usage at cost during your free trial",
  final: "Usage at cost since your last bill",
  monthly: "Usage at cost for the month",
  invoice: "Usage at cost for your last billing period",
};

/**
 * A3 (13 Dec): a yearly plan's usage at cost is charged every month, on its own invoice, so
 * phone, texts and other pay-per-use aren't carried for a year. Only the latest finished month is
 * queued (14 Dec): anything earlier since the last charge is in it ("charged through"), so a plan
 * already months in gets one charge, never a burst. The unique period start dedupes; returns how
 * many rows it queued.
 */
export async function queueYearlyMonths(db: ServiceClient, now = new Date()): Promise<number> {
  const { data: bills, error } = await db
    .from("org_billing")
    .select("organization_id, current_period_end")
    .eq("billing_interval", "year")
    .in("status", ["active", "past_due"])
    .not("current_period_end", "is", null);
  if (error) throw new Error(`billing: reading yearly plans failed: ${error.message}`);
  let queued = 0;
  for (const b of bills ?? []) {
    const w = latestYearlyMonth(new Date(b.current_period_end!), now);
    if (!w) continue;
    const { data, error: upsertError } = await db
      .from("usage_charges")
      .upsert(
        {
          organization_id: b.organization_id,
          kind: "monthly",
          period_start: iso(w.start),
          period_end: iso(w.end),
        },
        { onConflict: "organization_id,kind,period_start", ignoreDuplicates: true },
      )
      .select("id");
    if (upsertError)
      throw new Error(`billing: queueing a yearly month failed: ${upsertError.message}`);
    queued += data?.length ?? 0;
  }
  return queued;
}

/**
 * One business's part of a charge, saved on the row before Stripe is called, so a retry charges
 * exactly the same days and amount ("charged through", 14 Dec). `before` is its date before.
 */
interface PlannedLine {
  tenantId: string;
  name: string;
  from: Day;
  to: Day;
  before: Day | null;
  cents: number;
  parts: UsagePart[];
}

type Row = {
  id: string;
  organization_id: string;
  kind: string;
  stripe_invoice_id: string | null;
  period_start: string;
  period_end: string;
  created_at: string;
  lines: unknown;
};

const dayDate = (day: Day) => new Date(`${day}T00:00:00Z`);

/** Each business's "charged through" day, by tenant id. */
async function throughOf(db: ServiceClient, tenantIds: string[]): Promise<Map<string, Day>> {
  if (!tenantIds.length) return new Map();
  const { data, error } = await db
    .from("usage_charged_through")
    .select("tenant_id, through")
    .in("tenant_id", tenantIds);
  if (error) throw new Error(`billing: reading charged-through days failed: ${error.message}`);
  return new Map((data ?? []).map((r) => [r.tenant_id, r.through]));
}

async function setThrough(db: ServiceClient, tenantId: string, through: Day): Promise<void> {
  const { error } = await db
    .from("usage_charged_through")
    .upsert({ tenant_id: tenantId, through, updated_at: new Date().toISOString() });
  if (error) throw new Error(`billing: saving a charged-through day failed: ${error.message}`);
}

/** A charge that never reached Stripe gives its days back, unless a later charge moved past. */
async function giveBack(db: ServiceClient, line: PlannedLine): Promise<void> {
  const now = await throughOf(db, [line.tenantId]);
  if (now.get(line.tenantId) !== line.to) return;
  if (line.before) await setThrough(db, line.tenantId, line.before);
  else await db.from("usage_charged_through").delete().eq("tenant_id", line.tenantId);
}

/**
 * The day a business that was never charged starts from: the charge's own period start, or the
 * start of the year for a yearly plan's month (so the months before it are in its first charge).
 */
function firstDay(row: Row, currentPeriodEnd: string | null): Day {
  if (row.kind === "monthly" && currentPeriodEnd) {
    return dayOf(addMonths(new Date(currentPeriodEnd), -12).getTime());
  }
  return dayOf(Date.parse(row.period_start));
}

/**
 * TestFi (review fix, 16 Dec): a plan started with a free-forever code is a tester's. We absorb
 * its usage at cost: nothing is charged (there is no card), and its days count as charged, so a
 * later paid plan never picks them up.
 */
async function isTesterPlan(stripe: Stripe, subscriptionId: string | null): Promise<boolean> {
  if (!subscriptionId) return false;
  return isFreeCodeSubscription(await stripe.subscriptions.retrieve(subscriptionId));
}

/** A tester's charge: every business is marked charged through its last day, never back. */
async function absorbUsage(db: ServiceClient, row: Row): Promise<void> {
  const { data: tenants, error } = await db
    .from("tenants")
    .select("id")
    .eq("organization_id", row.organization_id)
    .not("zernio_profile_id", "is", null);
  if (error) throw new Error(`billing: reading the businesses failed: ${error.message}`);
  const ids = (tenants ?? []).map((t) => t.id);
  const through = await throughOf(db, ids);
  const last = lastChargeDay(row.kind as UsageKind, Date.parse(row.period_end));
  for (const id of ids) {
    const now = through.get(id);
    if (!now || now < last) await setThrough(db, id, last);
  }
}

/** Each business's days and pay-per-use for this charge, from Zernio (businesses with no days left out). */
async function readUsage(
  db: ServiceClient,
  social: SocialProvider,
  row: Row,
  currentPeriodEnd: string | null,
): Promise<PlannedLine[]> {
  const { data: tenants, error } = await db
    .from("tenants")
    .select("id, name, zernio_profile_id")
    .eq("organization_id", row.organization_id)
    .not("zernio_profile_id", "is", null);
  if (error) throw new Error(`billing: reading the businesses failed: ${error.message}`);
  const through = await throughOf(
    db,
    (tenants ?? []).map((t) => t.id),
  );
  const last = lastChargeDay(row.kind as UsageKind, Date.parse(row.period_end));
  const first = firstDay(row, currentPeriodEnd);
  const out: PlannedLine[] = [];
  for (const t of tenants ?? []) {
    const before = through.get(t.id) ?? null;
    const days = chargeDays(before, first, last);
    if (!days) continue;
    const totals = await social.getUsageCost({
      profileId: t.zernio_profile_id!,
      ...days,
      signal: AbortSignal.timeout(15_000),
    });
    const { cents, parts } = usageParts(totals);
    out.push({ tenantId: t.id, name: t.name, ...days, before, cents, parts });
  }
  return out;
}

/** The usage at cost items Stripe already has for this charge (on any invoice, or pending). */
async function itemsOfRow(
  stripe: Stripe,
  customer: string,
  rowId: string,
  renewalId: string | null,
): Promise<Set<string>> {
  const items = await stripe.invoiceItems.list({ customer, limit: 100 });
  const tenants = new Set<string>();
  for (const i of items.data) {
    if (i.metadata?.kind !== "usage_at_cost" || !i.metadata.tenant_id) continue;
    const invoice = typeof i.invoice === "string" ? i.invoice : (i.invoice?.id ?? null);
    if (i.metadata.usage_charge_id === rowId || (renewalId && invoice === renewalId)) {
      tenants.add(i.metadata.tenant_id);
    }
  }
  return tenants;
}

/**
 * The jobs route: adds each queued organization's usage at cost. Renewals get one line per
 * business on the invoice Stripe is about to charge (same billing cycle). Everything else gets its
 * own invoice, charged to the card on file: a trial cancelled before its first invoice, a paid
 * plan that ended, a yearly plan's month, and a renewal Stripe finalized before the lines were
 * added (T89, 13 Dec).
 *
 * "Charged through" (14 Dec): each business's days run from the day after its last charge, and
 * the date moves when the charge is planned (saved on the row first, so retries charge the same
 * days and amount). One charge at a time per organization. Under $1 on its own invoice waits for
 * the next charge. A charge that keeps failing gives back the days Stripe never got.
 */
export async function chargeUsageAtCost(deps: {
  db: ServiceClient;
  stripe: Stripe | null;
  social: () => SocialProvider;
  shouldContinue?: () => boolean;
}): Promise<{ added: number; none: number }> {
  const { db, stripe } = deps;
  const result = { added: 0, none: 0 };
  if (!stripe) return result;
  const { data: rows } = await db
    .from("usage_charges")
    .select(
      "id, organization_id, kind, stripe_invoice_id, period_start, period_end, created_at, lines",
    )
    .eq("status", "pending")
    .order("created_at")
    .limit(20);
  // An organization whose earlier charge is still unfinished waits for it this run.
  const busy = new Set<string>();
  for (const row of (rows ?? []) as Row[]) {
    if (deps.shouldContinue && !deps.shouldContinue()) break;
    if (busy.has(row.organization_id)) continue;
    const done = async (
      status: "added" | "none" | "failed",
      extra: { amount_cents?: number; lines?: PlannedLine[] } = {},
    ) => {
      await db
        .from("usage_charges")
        .update({
          status,
          amount_cents: extra.amount_cents ?? 0,
          lines: (extra.lines ?? []) as unknown as never,
          done_at: new Date().toISOString(),
        })
        .eq("id", row.id);
    };
    let customer: string | null = null;
    let plan: PlannedLine[] | null =
      Array.isArray(row.lines) && row.lines.length ? (row.lines as PlannedLine[]) : null;
    try {
      const { data: bill } = await db
        .from("org_billing")
        .select("stripe_customer_id, current_period_end, stripe_subscription_id")
        .eq("organization_id", row.organization_id)
        .maybeSingle();
      if (!bill) {
        await done("none");
        result.none++;
        continue;
      }
      customer = bill.stripe_customer_id;

      // A tester's plan (free-forever code): nothing charged, its days absorbed. A charge
      // already planned (a retry) goes on as planned.
      if (!plan && (await isTesterPlan(stripe, bill.stripe_subscription_id))) {
        await absorbUsage(db, row);
        await done("none");
        await auditOrg(db, row.organization_id, "billing.usage_at_cost_absorbed", "system", {
          kind: row.kind,
        });
        result.none++;
        continue;
      }

      // The renewal invoice, when it's still a draft: the lines go on it.
      let renewal: string | null = null;
      if (row.kind === "invoice") {
        const invoice = await stripe.invoices.retrieve(row.stripe_invoice_id!);
        if (invoice.status === "draft") renewal = invoice.id!;
      }

      if (!plan) {
        const read = await readUsage(db, deps.social(), row, bill.current_period_end);
        const charged = read.filter((l) => l.cents > 0);
        const total = charged.reduce((n, l) => n + l.cents, 0);
        if (waitsForMore(row.kind as UsageKind, renewal === null, total)) {
          // Under $1 on its own invoice: nothing moves, the next charge includes these days.
          await done("none", { lines: charged });
          result.none++;
          continue;
        }
        if (total > 0) {
          const { error } = await db
            .from("usage_charges")
            .update({ lines: charged as unknown as never })
            .eq("id", row.id);
          if (error) throw new Error(`billing: saving the charge failed: ${error.message}`);
        }
        // Every business read is now charged through its last day (no usage: nothing owed).
        for (const l of read) await setThrough(db, l.tenantId, l.to);
        if (!total) {
          await done("none");
          result.none++;
          continue;
        }
        plan = charged;
      } else {
        // A retry: the plan was saved first, so make sure its days are marked too (a run that
        // stopped in between), never moving a date back.
        const through = await throughOf(
          db,
          plan.map((l) => l.tenantId),
        );
        for (const l of plan) {
          const now = through.get(l.tenantId);
          if (!now || now < l.to) await setThrough(db, l.tenantId, l.to);
        }
      }

      const total = plan.reduce((n, l) => n + l.cents, 0);
      // A renewal Stripe finalized after some lines went on it (T89 A2): the rest go on their own
      // invoice. Lines are found by the charge's id, or on that renewal invoice.
      const onRenewal =
        row.kind === "invoice" && renewal === null
          ? await itemsOfRow(stripe, bill.stripe_customer_id, row.id, row.stripe_invoice_id)
          : new Set<string>();
      const todo = plan.filter((l) => !onRenewal.has(l.tenantId));
      let invoiceId = renewal;
      const ownInvoice = renewal === null && todo.length > 0;
      if (ownInvoice) {
        const invoice = await stripe.invoices.create(
          {
            customer: bill.stripe_customer_id,
            collection_method: "charge_automatically",
            auto_advance: false,
            pending_invoice_items_behavior: "exclude",
            description: OWN_INVOICE[row.kind] ?? OWN_INVOICE.invoice,
            metadata: { kind: "usage_at_cost", organization_id: row.organization_id },
          },
          { idempotencyKey: `usage-invoice:${row.id}` },
        );
        invoiceId = invoice.id!;
      }
      for (const l of todo) {
        await stripe.invoiceItems.create(
          {
            customer: bill.stripe_customer_id,
            invoice: invoiceId!,
            amount: l.cents,
            currency: "usd",
            description: usageLineText(l.name, dayDate(l.from), dayDate(l.to), l.parts),
            metadata: { kind: "usage_at_cost", tenant_id: l.tenantId, usage_charge_id: row.id },
          },
          // The invoice is in the key: a line that moves to its own invoice is a new line.
          { idempotencyKey: `usage-item:${row.id}:${l.tenantId}:${invoiceId}` },
        );
      }
      if (ownInvoice) {
        // A retried run may find it finalized already: finalize only a draft.
        const current = await stripe.invoices.retrieve(invoiceId!);
        const finalized =
          current.status === "draft" ? await stripe.invoices.finalizeInvoice(invoiceId!) : current;
        if (finalized.status === "open") {
          await stripe.invoices.pay(invoiceId!).catch((e: unknown) => {
            // A decline leaves the invoice open: Stripe's own retries and emails take over.
            Sentry.captureException(e, { extra: { organizationId: row.organization_id } });
          });
        }
      }
      await done("added", { amount_cents: total, lines: plan });
      await auditOrg(db, row.organization_id, "billing.usage_at_cost", "system", {
        kind: row.kind,
        invoice: invoiceId,
        own_invoice: ownInvoice,
        cents: total,
        businesses: plan.length,
      });
      result.added++;
    } catch (error) {
      // Left pending: the next run tries again (the saved plan and idempotency keys keep it the
      // same charge, once).
      busy.add(row.organization_id);
      Sentry.captureException(error, {
        extra: {
          organizationId: row.organization_id,
          usageChargeId: row.id,
          step: "usage-at-cost",
        },
      });
      // Stripe keeps idempotency keys for 24 hours: past that, a retry could add a second
      // invoice, so the row stops (Sentry has it) and gives back the days Stripe never got.
      if (Date.now() - new Date(row.created_at).getTime() > 20 * 60 * 60_000) {
        await giveUp(db, stripe, row, customer, plan, done).catch((e: unknown) =>
          // Couldn't check Stripe: stays pending, the next run checks again.
          Sentry.captureException(e, { extra: { usageChargeId: row.id, step: "usage-give-up" } }),
        );
      }
    }
  }
  return result;
}

/** A charge that kept failing: the businesses Stripe never got a line for get their days back. */
async function giveUp(
  db: ServiceClient,
  stripe: Stripe,
  row: Row,
  customer: string | null,
  plan: PlannedLine[] | null,
  done: (
    status: "failed",
    extra: { amount_cents?: number; lines?: PlannedLine[] },
  ) => Promise<void>,
): Promise<void> {
  let charged = new Set<string>();
  if (plan?.length && customer) {
    charged = await itemsOfRow(stripe, customer, row.id, row.stripe_invoice_id);
    for (const l of plan) if (!charged.has(l.tenantId)) await giveBack(db, l);
  }
  const kept = (plan ?? []).filter((l) => charged.has(l.tenantId));
  await done("failed", {
    amount_cents: kept.reduce((n, l) => n + l.cents, 0),
    lines: plan ?? [],
  });
  await auditOrg(db, row.organization_id, "billing.usage_at_cost_failed", "system", {
    kind: row.kind,
    businesses_given_back: (plan?.length ?? 0) - kept.length,
  });
}
