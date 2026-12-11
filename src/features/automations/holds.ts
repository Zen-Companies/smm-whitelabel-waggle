import { platformLabel } from "@/lib/social/platforms";
import type { LinkFact } from "./chat";

// Teach Waggle → Automations, part 3 (decisions 11, 12, 13 of 10 Dec): Waggle switches
// automations off for a reason (the owner paused automations, an account disconnected, a fact
// they send left Business info) and remembers which were on (automation_holds). One goes back on
// only when its last hold is lifted; one the owner had switched off was never held, so it stays
// off. Pure, tested.

export type HoldKind = "comment" | "flow" | "sequence";
export type HoldReason = "paused" | "disconnected" | "fact_removed";
/** A Business info fact an automation sends: a link, or the menu photo (decision 6b). */
export type HeldFact = LinkFact | "menu_photo";

export interface Hold {
  kind: HoldKind;
  automationId: string;
  reason: HoldReason;
  /** disconnected: the account (social_accounts.id). */
  socialAccountId: string | null;
  /** fact_removed: which fact, and the value the automation still holds. */
  fact: HeldFact | null;
  factValue: string | null;
}

/** An automation Waggle can switch on and off. */
export interface Switchable {
  kind: HoldKind;
  id: string;
  on: boolean;
  /** The Zernio account it runs on, when Zernio says (chat flows don't). */
  accountId: string | null;
}

export const holdKey = (kind: HoldKind, id: string) => `${kind}:${id}`;

/**
 * Pure: what a new hold covers. The automations in scope that are on, and the ones in scope
 * already held for another reason (they were on, and must stay off until every hold is lifted).
 * `switchOff` are the ones to switch off now.
 */
export function toHold(
  items: readonly Switchable[],
  held: readonly Pick<Hold, "kind" | "automationId">[],
  inScope: (s: Switchable) => boolean,
): { hold: Switchable[]; switchOff: Switchable[] } {
  const heldKeys = new Set(held.map((h) => holdKey(h.kind, h.automationId)));
  const hold = items.filter((s) => inScope(s) && (s.on || heldKeys.has(holdKey(s.kind, s.id))));
  return { hold, switchOff: hold.filter((s) => s.on) };
}

/**
 * Pure: lifting some holds. The automations that go back on are those with no hold left; the
 * rest stay off for their other reason.
 */
export function toRestore(
  all: readonly Pick<Hold, "kind" | "automationId" | "reason" | "fact">[],
  lifted: readonly Pick<Hold, "kind" | "automationId" | "reason" | "fact">[],
): { kind: HoldKind; id: string }[] {
  const same = (a: (typeof all)[number], b: (typeof all)[number]) =>
    a.kind === b.kind &&
    a.automationId === b.automationId &&
    a.reason === b.reason &&
    (a.fact ?? null) === (b.fact ?? null);
  const left = all.filter((h) => !lifted.some((l) => same(h, l)));
  const out = new Map<string, { kind: HoldKind; id: string }>();
  for (const l of lifted) {
    const key = holdKey(l.kind, l.automationId);
    if (left.some((h) => holdKey(h.kind, h.automationId) === key)) continue;
    out.set(key, { kind: l.kind, id: l.automationId });
  }
  return [...out.values()];
}

/** A fact's name on a card ("Paused: Booking link removed from Business info"). */
export const HELD_FACT_LABEL: Record<HeldFact, string> = {
  booking: "Booking link",
  menu: "Menu link",
  website: "Website",
  shop: "Shop link",
  menu_photo: "Menu photo",
};

/** The card's line about why Waggle paused it, with the one way to fix it. */
export interface HoldNote {
  line: string;
  action: string;
  href: string;
}

/**
 * Pure: a held card's line (decisions 11–13), the most useful first: a disconnected account
 * (Reconnect), a removed fact (Business info), then the owner's own pause (Turn back on).
 */
export function holdNote(
  holds: readonly Pick<Hold, "reason" | "fact">[],
  platform: string | null,
): HoldNote | null {
  const disconnected = holds.find((h) => h.reason === "disconnected");
  if (disconnected) {
    return {
      line: `Paused: ${platform ? platformLabel(platform) : "Account"} disconnected`,
      action: "Reconnect",
      href: "/settings/accounts",
    };
  }
  const removed = holds.find((h) => h.reason === "fact_removed" && h.fact);
  if (removed?.fact) {
    return {
      line: `Paused: ${HELD_FACT_LABEL[removed.fact]} removed from Business info`,
      action: "Business info",
      href: "/teach/business-info",
    };
  }
  if (holds.some((h) => h.reason === "paused")) {
    return { line: "Paused: all automations paused", action: "Turn back on", href: "/teach" };
  }
  return null;
}
