import { tryWording } from "./connect-story";
import { isPaying, platformName, type Stage } from "./derive";

// Staff → Customers, the one-line summary (hotfix 6 Dec): where a customer is stuck and the facts,
// so a try with nothing back isn't read as "connect failed". Pure, tested. Counts, platforms and
// times only: never anything the customer typed (CLAUDE.md rule 10).

export interface SummaryTry {
  platform: string;
  outcome: string | null;
  startedAt: string;
  /** Known on the business page; the list only has the outcome. */
  returnedAt?: string | null;
}

export interface SummaryInput {
  stage: Stage;
  attempts: readonly SummaryTry[];
  /** Platforms connected now (released ones left out). */
  connected: readonly string[];
  /** Step 2's read of 30 days still running. */
  reading: boolean;
  billing: { status: string | null; trialEndsAt: string | null; planLabel: string } | null;
  lastActivityAt: string | null;
  /** From their newest feedback note (contact_ok) and their SMS choice; null when not given. */
  contact?: { feedbackOk: boolean | null; smsOk: boolean | null };
  now: Date;
}

const dayMonth = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const hourMin = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });

/** "07:27 UTC" today, else "5 Dec 07:27 UTC". */
export function whenText(iso: string, now: Date): string {
  const sameDay = iso.slice(0, 10) === now.toISOString().slice(0, 10);
  return `${sameDay ? "" : `${dayMonth(iso)} `}${hourMin(iso)} UTC`;
}

/** "3 tries (LinkedIn, Threads ×2)": platforms in the order first tried. */
export function triesPhrase(attempts: readonly SummaryTry[]): string {
  const n = attempts.length;
  if (!n) return "no tries yet";
  const counts = new Map<string, number>();
  for (const a of [...attempts].sort((x, y) => Date.parse(x.startedAt) - Date.parse(y.startedAt)))
    counts.set(a.platform, (counts.get(a.platform) ?? 0) + 1);
  const parts = [...counts].map(([p, c]) => (c > 1 ? `${platformName(p)} ×${c}` : platformName(p)));
  return `${n} ${n === 1 ? "try" : "tries"} (${parts.join(", ")})`;
}

/** What came of the tries: "nothing finished", or "1 in progress · 2 didn't finish". */
export function triesResult(attempts: readonly SummaryTry[], now: Date): string | null {
  if (!attempts.length) return null;
  let open = 0;
  let unfinished = 0;
  let errors = 0;
  let noAccount = 0;
  let connected = 0;
  for (const a of attempts) {
    // The list has no return time: an outcome other than "abandoned" means they came back.
    const returnedAt =
      a.returnedAt !== undefined
        ? a.returnedAt
        : a.outcome !== null && a.outcome !== "abandoned"
          ? a.startedAt
          : null;
    const w = tryWording({ ...a, returnedAt }, now);
    if (a.outcome === "connected") connected++;
    else if (a.outcome === "failed") errors++;
    else if (a.outcome === "returned_without_account") noAccount++;
    else if (w.inProgress) open++;
    else if (returnedAt === null) unfinished++;
  }
  if (unfinished === attempts.length) return "nothing finished";
  return [
    connected ? `${connected} connected` : null,
    open ? `${open} in progress` : null,
    errors ? `${errors} came back with an error` : null,
    noAccount ? `${noAccount} came back without an account` : null,
    unfinished ? `${unfinished} didn't finish` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function stuckPhrase(input: SummaryInput): string {
  switch (input.stage) {
    case "no_business":
      return "Stuck at: connecting · never tapped a platform";
    case "connect":
      return "Stuck at: connecting";
    case "step2":
      return input.reading ? "Connected · reading" : "Stuck at: setup";
    case "step3":
      return "Stuck at: setup";
    case "checkout":
      return "Stuck at: card";
    case "active":
      return "Active";
  }
}

function billingPhrase(b: SummaryInput["billing"]): string | null {
  if (!b) return null;
  if (b.status === "trialing")
    return b.trialEndsAt ? `free month until ${dayMonth(b.trialEndsAt)}` : "on the free month";
  if (isPaying(b.status)) return b.planLabel;
  return "no card yet";
}

/**
 * The summary line. `short` (the list row): where they're stuck and the tries only; the business
 * page adds last activity, the plan and contact consent. Parts with no data are left out.
 */
export function customerSummary(input: SummaryInput, opts: { short?: boolean } = {}): string {
  const parts: (string | null)[] = [stuckPhrase(input)];
  if (input.stage === "connect") {
    parts.push(triesPhrase(input.attempts), triesResult(input.attempts, input.now));
  } else if (
    input.connected.length &&
    input.stage !== "no_business" &&
    !(input.stage === "step2" && input.reading)
  ) {
    parts.push(`${input.connected.map(platformName).join(", ")} connected`);
  }
  if (!opts.short) {
    if (input.lastActivityAt)
      parts.push(`last active ${whenText(input.lastActivityAt, input.now)}`);
    parts.push(billingPhrase(input.billing));
    const c = input.contact;
    if (c?.feedbackOk === true) parts.push("OK to contact ✓");
    if (c?.feedbackOk === false) parts.push("asked not to be contacted");
    if (c?.smsOk === true) parts.push("texts OK ✓");
    if (c?.smsOk === false) parts.push("no texts");
  }
  return parts.filter(Boolean).join(" · ");
}
