import { BUSINESS_FIELDS, type SetupItem } from "./model";

// The review screen (board "Set up with your AI", screen 6, approved 30 Nov): one "Looks right"
// for everything, with each price called out: a price needs its own tick before "Looks right"
// works. Pure, tested.

/** The items that need their own tick: offers with a price. */
export function pricesToTick(items: readonly SetupItem[]): SetupItem[] {
  return items.filter((i) => i.kind === "offer" && !!i.price);
}

export type ConfirmCheck =
  { ok: true } | { ok: false; reason: "nothing" | "prices"; unticked: string[] };

/** Pure: "Looks right" works once there is something and every price is ticked. */
export function canConfirm(
  items: readonly SetupItem[],
  ticked: ReadonlySet<string> | readonly string[],
): ConfirmCheck {
  if (!items.length) return { ok: false, reason: "nothing", unticked: [] };
  const set = ticked instanceof Set ? ticked : new Set(ticked as readonly string[]);
  const unticked = pricesToTick(items)
    .map((i) => i.id)
    .filter((id) => !set.has(id));
  return unticked.length ? { ok: false, reason: "prices", unticked } : { ok: true };
}

export interface ReviewGroups {
  business: SetupItem[];
  offers: SetupItem[];
  answers: SetupItem[];
  voice: SetupItem | null;
}

/** Pure: the review's sections, business fields in their usual order, newest voice. */
export function reviewGroups(items: readonly SetupItem[]): ReviewGroups {
  const order = (i: SetupItem) => BUSINESS_FIELDS.indexOf(i.field ?? "name");
  return {
    business: items.filter((i) => i.kind === "business").sort((a, b) => order(a) - order(b)),
    // Prices first: they're called out.
    offers: items
      .filter((i) => i.kind === "offer")
      .sort((a, b) => Number(!!b.price) - Number(!!a.price)),
    answers: items.filter((i) => i.kind === "answer"),
    voice:
      items
        .filter((i) => i.kind === "voice")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null,
  };
}

/** "From Claude: check these" / "From your AI: check these" (paste or several). */
export function reviewTitle(items: readonly SetupItem[]): string {
  const names = new Set(
    items.map((i) => (i.source === "paste" ? null : i.clientName)).filter(Boolean),
  );
  const one = names.size === 1 && items.every((i) => i.source === "assistant");
  return `From ${one ? [...names][0] : "your AI"}: check these`;
}

/** "Looks right · Next, what you missed" and the line saying what a tick is for. */
export function confirmLabel(check: ConfirmCheck, next: string): string {
  if (check.ok) return `Looks right · ${next}`;
  if (check.reason === "prices") {
    const n = check.unticked.length;
    return n === 1 ? "Confirm 1 price first" : `Confirm ${n} prices first`;
  }
  return "Nothing to check yet";
}
