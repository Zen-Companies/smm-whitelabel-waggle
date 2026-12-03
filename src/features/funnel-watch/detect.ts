import type { OwnerFacts } from "./facts-assemble";

// Pure drop-off detection: facts about owners in, drop-offs out. No I/O, no clock reads.

export const DROP_OFF_KINDS = [
  "never_connected",
  "empty_scan",
  "quit_setup",
  "left_checkout",
  "trial_cancelled",
  "first_charge_failed",
] as const;
export type DropOffKind = (typeof DROP_OFF_KINDS)[number];

export const NEVER_CONNECTED_AFTER_MS = 60 * 60_000;
export const QUIT_SETUP_AFTER_MS = 60 * 60_000;
export const LEFT_CHECKOUT_AFTER_MS = 30 * 60_000;

export interface DropOff {
  kind: DropOffKind;
  /** `${kind}:${organizationId ?? userId}`: one alert per owner per kind, ever. */
  subjectKey: string;
  /** The moment that made it fire. */
  at: string;
  facts: OwnerFacts;
}

const ms = (iso: string): number => Date.parse(iso);

/** The moment each kind fires for this owner, or null when it does not. */
function firedAt(kind: DropOffKind, f: OwnerFacts, now: Date): string | null {
  switch (kind) {
    case "never_connected":
      return f.connectStartedAt === null &&
        now.getTime() - ms(f.signedUpAt) >= NEVER_CONNECTED_AFTER_MS
        ? f.signedUpAt
        : null;
    case "empty_scan":
      return f.scanFinishedAt !== null && f.missedCount === 0 ? f.scanFinishedAt : null;
    case "quit_setup":
      // D4: setup_passed, then no setup_finished and no activity for 60 min.
      return f.setupPassed &&
        !f.setupDone &&
        f.setupScreen !== null &&
        now.getTime() - ms(f.lastActivityAt) >= QUIT_SETUP_AFTER_MS
        ? f.lastActivityAt
        : null;
    case "left_checkout": {
      const opened = f.checkoutOpenedAt;
      if (opened === null) return null;
      if (f.cardAddedAt !== null && ms(f.cardAddedAt) > ms(opened)) return null;
      if (
        f.billingStatus === "active" ||
        f.billingStatus === "trialing" ||
        f.billingStatus === "past_due"
      ) {
        return null;
      }
      const expired = f.checkoutExpiredAt !== null && ms(f.checkoutExpiredAt) > ms(opened);
      return expired || now.getTime() - ms(opened) >= LEFT_CHECKOUT_AFTER_MS ? opened : null;
    }
    case "trial_cancelled":
      return f.trialCanceledAt;
    case "first_charge_failed":
      return f.firstChargeFailedAt;
  }
}

export function detectDropOffs(
  facts: readonly OwnerFacts[],
  now: Date,
  startedAt: Date,
): DropOff[] {
  const out: DropOff[] = [];
  for (const f of facts) {
    if (f.isInternal) continue;
    for (const kind of DROP_OFF_KINDS) {
      const at = firedAt(kind, f, now);
      if (at === null || ms(at) < startedAt.getTime()) continue;
      out.push({ kind, subjectKey: `${kind}:${f.organizationId ?? f.userId}`, at, facts: f });
    }
  }
  return out;
}
