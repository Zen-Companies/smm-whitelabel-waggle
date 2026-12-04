// Our own checkout page (board "Embedded checkout", approved 3 Dec): a free month is paid for on
// app.gowaggle.ai/checkout with Stripe's form inside it. The page's address carries the plan and
// where to go after (ok: the page the success comes back to; no: backing out). Pure.

import type { Interval } from "./catalog";
import { isPaidPlanId, type PaidPlanId } from "./plans";

export const CHECKOUT_PAGE = "/checkout";

export interface CheckoutPageParams {
  plan: PaidPlanId;
  interval: Interval;
  /** The page the success comes back to, ready for Stripe's parameters ("…?…&"), or null. */
  returnTo: string | null;
  /** Where "Not now" and a backed-out checkout go. */
  cancelPath: string;
  /**
   * Combined onboarding (5 Dec): opened from Walter's plan page ("dms": the DMs path), so the page
   * uses his words ("SOLO · FIRST MONTH FREE", Today $0 / After 30 days, Not now, stay on Free).
   */
  from?: CheckoutFrom;
}

export const CHECKOUT_FROM = ["dms", "engagement"] as const;
export type CheckoutFrom = (typeof CHECKOUT_FROM)[number];
const isCheckoutFrom = (v: unknown): v is CheckoutFrom =>
  typeof v === "string" && (CHECKOUT_FROM as readonly string[]).includes(v);

const BASE = "http://waggle.local";

/** Pure: a path on this site (no other site, no backslash tricks), else null. */
export function sitePath(raw: unknown): string | null {
  if (typeof raw !== "string" || !/^\/(?![/\\])[^\s\\]{0,400}$/.test(raw)) return null;
  try {
    return new URL(raw, BASE).origin === BASE ? raw : null;
  } catch {
    return null;
  }
}

/** Pure: the checkout page's address for a plan. */
export function checkoutPageHref(p: CheckoutPageParams): string {
  const q = new URLSearchParams({ plan: p.plan, interval: p.interval });
  if (p.returnTo) q.set("ok", p.returnTo);
  q.set("no", p.cancelPath);
  if (p.from) q.set("from", p.from);
  return `${CHECKOUT_PAGE}?${q.toString()}`;
}

/** Pure: the checkout page's parameters, or null when the plan or a path isn't valid. */
export function parseCheckoutPage(
  params: Record<string, string | string[] | undefined>,
): CheckoutPageParams | null {
  const one = (k: string) => {
    const v = params[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const plan = one("plan");
  if (!isPaidPlanId(plan)) return null;
  const interval: Interval = one("interval") === "year" ? "year" : "month";
  const rawOk = one("ok");
  const returnTo = rawOk ? sitePath(rawOk) : null;
  if (rawOk && !returnTo) return null;
  const cancelPath = sitePath(one("no")) ?? "/connect-more?checkout=cancelled";
  const from = one("from");
  return { plan, interval, returnTo, cancelPath, ...(isCheckoutFrom(from) ? { from } : {}) };
}
