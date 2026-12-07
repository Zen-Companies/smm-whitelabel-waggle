// Onboarding fix 1 (4 Dec, "the email confirms itself"): what an alert does for an Owner who
// hasn't opened Waggle's confirm link yet. Pure, tested.

/** Alerts that mean "a customer wrote and it needs you". */
export const FIRST_ALERT_KINDS: ReadonlySet<string> = new Set([
  "escalation",
  "lead",
  "draft_waiting",
  "ad_lead",
]);

/**
 * Pure: the first message alert goes to an unconfirmed Owner (content-free, its button confirms
 * the address and opens the message); every later one waits for the confirm, as before, with at
 * most one reminder a day. Admins and members who haven't confirmed only ever wait.
 */
export function unconfirmedAlertAction(input: {
  kind: string;
  role: string;
  hadFirstAlert: boolean;
}): "first_alert" | "wait" {
  if (input.role !== "owner" || input.hadFirstAlert) return "wait";
  return FIRST_ALERT_KINDS.has(input.kind) ? "first_alert" : "wait";
}

/** The page the first alert's button opens (an allowed confirm-and-open page). */
export function firstAlertPage(alert: { kind: string; itemId: string | null }): string {
  if (alert.kind === "ad_lead") return "/contacts/ad-leads";
  if ((alert.kind === "escalation" || alert.kind === "lead") && alert.itemId) {
    return `/inbox/items/${alert.itemId}`;
  }
  return "/inbox";
}
