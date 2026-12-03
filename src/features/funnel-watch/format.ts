import { isPlanId, PLANS } from "@/features/billing";
import type { DropOff, DropOffKind } from "./detect";
import { DROP_OFF_KINDS } from "./detect";
import type { OwnerFacts } from "./facts-assemble";

// Alert copy for the funnel watcher. Pure. Only ids, times, counts and labels go in; never a
// customer's message text (rule 10). Lines with no value are left out.

const TITLES: Record<DropOffKind, string> = {
  never_connected: "Signed up, didn't connect",
  empty_scan: "Empty What you missed",
  quit_setup: "Quit setup",
  left_checkout: "Left checkout",
  trial_cancelled: "Cancelled the free month",
  first_charge_failed: "First charge failed",
};

const ROLLUP_LABELS: Record<DropOffKind, string> = {
  never_connected: "never connected",
  empty_scan: "empty scan",
  quit_setup: "quit setup",
  left_checkout: "left checkout",
  trial_cancelled: "cancelled the free month",
  first_charge_failed: "first charge failed",
};

function planName(plan: string): string {
  if (isPlanId(plan)) return PLANS[plan].name;
  return plan.charAt(0).toUpperCase() + plan.slice(1);
}

function span(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} d`;
}

/**
 * "signed up N before" the drop-off moment (whole min under 60, h under 48, else d). A
 * never_connected drop-off fires at the sign-up itself (gap 0), so it says "N ago" from `now`.
 * Empty when a time does not parse.
 */
function signupClause(d: DropOff, now: Date): string {
  const signed = Date.parse(d.facts.signedUpAt);
  const at = Date.parse(d.at);
  if (Number.isNaN(signed) || Number.isNaN(at)) return "";
  if (d.kind === "never_connected") return ` · signed up ${span(now.getTime() - signed)} ago`;
  return ` · signed up ${span(at - signed)} before`;
}

/** The latest step the owner reached. */
function lastStep(f: OwnerFacts): string {
  if (f.checkoutOpenedAt !== null) return "Opened checkout";
  if (f.setupScreen !== null) return `Setup: ${f.setupScreen}`;
  if (f.scanFinishedAt !== null) return "Scan finished";
  if (f.connectedAt !== null) return "Connected";
  if (f.connectStartedAt !== null) return "Started connecting";
  return "Signed up";
}

export function formatAlert(d: DropOff, appUrl: string, now: Date): string {
  const f = d.facts;
  const lines = [
    `${TITLES[d.kind]} · ${f.business ?? "No business yet"}${f.plan ? ` (${planName(f.plan)})` : ""}`,
  ];
  if (f.source !== null) {
    const ad = f.source.utmContent ? ` ad ${f.source.utmContent}` : "";
    lines.push(`Came from: ${f.source.utmSource ?? "unknown"}${ad}${signupClause(d, now)}`);
  }
  lines.push(`Last step: ${lastStep(f)}`);
  if (f.missedCount !== null) lines.push(`Scan found: ${f.missedCount} missed messages`);
  if (f.checkoutExpiredAt !== null) lines.push("Stripe: checkout expired");
  lines.push(`Open: ${appUrl}/admin/customers/${f.tenantId ?? `user/${f.userId}`}`);
  return lines.join("\n");
}

export function formatRollup(counts: Partial<Record<DropOffKind, number>>): string {
  // Biggest group first; ties keep the kind order.
  const parts = DROP_OFF_KINDS.map((k) => ({ k, n: counts[k] ?? 0 }))
    .filter((c) => c.n > 0)
    .sort((x, y) => y.n - x.n)
    .map((c) => `${c.n} ${ROLLUP_LABELS[c.k]}`);
  return `10+ drop-offs in the last hour: ${parts.join(", ")}`;
}
