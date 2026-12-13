import "server-only";
import * as Sentry from "@sentry/nextjs";
import type Stripe from "stripe";
import type { SocialProvider } from "@/lib/social/types";
import type { getServiceClient } from "@/lib/supabase/service";
import { auditOrg } from "./billing-store";
import { usageLineText, usageParts, usageWindow, type UsagePart } from "./usage-at-cost";
import { uncoveredStart, yearlyMonthWindows } from "./usage-windows";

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
 * A3 (13 Dec): each finished month of a yearly plan's current year is queued, charged on its own
 * invoice, so phone, texts and other pay-per-use aren't carried for a year. Once a month per
 * organization (the unique period start dedupes). Returns how many rows it queued.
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
    for (const w of yearlyMonthWindows(new Date(b.current_period_end!), now)) {
      const { data } = await db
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
      queued += data?.length ?? 0;
    }
  }
  return queued;
}

/** The charges already settled for the organization that overlap [start, end). */
async function settledWindows(
  db: ServiceClient,
  orgId: string,
  rowId: string,
  start: Date,
  end: Date,
): Promise<{ settled: { start: number; end: number }[]; waiting: boolean }> {
  const { data, error } = await db
    .from("usage_charges")
    .select("id, status, period_start, period_end, created_at")
    .eq("organization_id", orgId)
    .neq("id", rowId)
    .lt("period_start", end.toISOString())
    .gt("period_end", start.toISOString());
  if (error) throw new Error(`billing: reading earlier charges failed: ${error.message}`);
  const sec = (t: string) => Math.floor(Date.parse(t) / 1000);
  return {
    settled: (data ?? [])
      .filter((r) => r.status === "added" || r.status === "none")
      .map((r) => ({ start: sec(r.period_start), end: sec(r.period_end) })),
    // An earlier charge inside this window that isn't done yet: wait for it, never charge twice.
    waiting: (data ?? []).some(
      (r) => r.status === "pending" && sec(r.period_end) < sec(end.toISOString()),
    ),
  };
}

interface BusinessUsage {
  tenantId: string;
  name: string;
  cents: number;
  parts: UsagePart[];
}

/** Each business's pay-per-use for the window, from Zernio; businesses with none are left out. */
async function usageFor(
  db: ServiceClient,
  social: SocialProvider,
  orgId: string,
  start: Date,
  end: Date,
): Promise<BusinessUsage[]> {
  const { data: tenants, error } = await db
    .from("tenants")
    .select("id, name, zernio_profile_id")
    .eq("organization_id", orgId)
    .not("zernio_profile_id", "is", null);
  if (error) throw new Error(`billing: reading the businesses failed: ${error.message}`);
  const window = usageWindow(start, end);
  const out: BusinessUsage[] = [];
  for (const t of tenants ?? []) {
    const totals = await social.getUsageCost({
      profileId: t.zernio_profile_id!,
      ...window,
      signal: AbortSignal.timeout(15_000),
    });
    const { cents, parts } = usageParts(totals);
    if (cents > 0) out.push({ tenantId: t.id, name: t.name, cents, parts });
  }
  return out;
}

/**
 * The jobs route: adds each queued organization's usage at cost. Renewals get one line per
 * business on the invoice Stripe is about to charge (same billing cycle). Everything else gets its
 * own invoice, charged to the card on file: a trial cancelled before its first invoice, a paid
 * plan that ended, a yearly plan's month, and a renewal Stripe finalized before the lines were
 * added (T89, 13 Dec). Idempotent per row and business, so a retried run never adds a line twice.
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
    .select("id, organization_id, kind, stripe_invoice_id, period_start, period_end, created_at")
    .eq("status", "pending")
    .order("created_at")
    .limit(20);
  for (const row of rows ?? []) {
    if (deps.shouldContinue && !deps.shouldContinue()) break;
    const done = async (
      status: "added" | "none" | "failed",
      extra: { amount_cents?: number; lines?: BusinessUsage[] } = {},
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
    try {
      const { data: bill } = await db
        .from("org_billing")
        .select("stripe_customer_id")
        .eq("organization_id", row.organization_id)
        .maybeSingle();
      if (!bill) {
        await done("none");
        result.none++;
        continue;
      }
      const end = new Date(row.period_end);
      // T89 (13 Dec): a window other charges already covered (a yearly renewal after its monthly
      // charges, a final charge after them) is charged only for what's left.
      const { settled, waiting } = await settledWindows(
        db,
        row.organization_id,
        row.id,
        new Date(row.period_start),
        end,
      );
      if (waiting) continue;
      const from = uncoveredStart(
        {
          start: Math.floor(Date.parse(row.period_start) / 1000),
          end: Math.floor(end.getTime() / 1000),
        },
        settled,
      );
      if (from === null) {
        await done("none");
        result.none++;
        continue;
      }
      const start = new Date(from * 1000);
      const usage = await usageFor(db, deps.social(), row.organization_id, start, end);
      const total = usage.reduce((n, u) => n + u.cents, 0);
      if (!total) {
        await done("none");
        result.none++;
        continue;
      }
      let invoiceId: string | null = null;
      if (row.kind === "invoice") {
        const invoice = await stripe.invoices.retrieve(row.stripe_invoice_id!);
        // Stripe finalized it before we got to it (T89 A2, 13 Dec): the usage goes on its own
        // invoice instead, so it's still charged, once.
        if (invoice.status === "draft") invoiceId = invoice.id!;
      }
      const ownInvoice = invoiceId === null;
      if (invoiceId === null) {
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
      for (const u of usage) {
        await stripe.invoiceItems.create(
          {
            customer: bill.stripe_customer_id,
            invoice: invoiceId,
            amount: u.cents,
            currency: "usd",
            description: usageLineText(u.name, start, new Date(end.getTime() - 1), u.parts),
            metadata: { kind: "usage_at_cost", tenant_id: u.tenantId },
          },
          { idempotencyKey: `usage-item:${row.id}:${u.tenantId}` },
        );
      }
      if (ownInvoice) {
        // A retried run may find it finalized already: finalize only a draft.
        const current = await stripe.invoices.retrieve(invoiceId);
        const finalized =
          current.status === "draft" ? await stripe.invoices.finalizeInvoice(invoiceId) : current;
        if (finalized.status === "open") {
          await stripe.invoices.pay(invoiceId).catch((e: unknown) => {
            // A decline leaves the invoice open: Stripe's own retries and emails take over.
            Sentry.captureException(e, { extra: { organizationId: row.organization_id } });
          });
        }
      }
      await done("added", { amount_cents: total, lines: usage });
      await auditOrg(db, row.organization_id, "billing.usage_at_cost", "system", {
        kind: row.kind,
        invoice: invoiceId,
        own_invoice: ownInvoice,
        cents: total,
        businesses: usage.length,
      });
      result.added++;
    } catch (error) {
      // Left pending: the next run tries again (the idempotency keys keep lines single).
      Sentry.captureException(error, {
        extra: {
          organizationId: row.organization_id,
          usageChargeId: row.id,
          step: "usage-at-cost",
        },
      });
      // Stripe keeps idempotency keys for 24 hours: past that, a retry could add a second
      // invoice, so the row stops (Sentry has it).
      if (Date.now() - new Date(row.created_at).getTime() > 20 * 60 * 60_000) {
        await done("failed");
      }
    }
  }
  return result;
}
