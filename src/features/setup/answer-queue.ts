import type { ServiceClient } from "@/lib/supabase/service";

// Free is back (board "The whole Free flow", approved 1 Dec): the merged "What you missed" screen
// and answering what's waiting one at a time. Live from the Inbox (webhooks keep it current), so a
// return visit needs no new read from Zernio.

const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * Pulled or live messages someone can still act on here, and those whose reply is being written
 * right now (classified, drafted: QA 2 Dec, a slow model must never make one vanish).
 */
const OPEN = ["awaiting_approval", "escalated", "awaiting_draft", "classified", "drafted"] as const;
const WRITING = new Set(["classified", "drafted"]);
const QUEUE_MAX = 50;

export interface QueueItem {
  itemId: string;
  kind: "dm" | "comment";
  author: string;
  text: string;
  receivedAt: string;
  /** DMs: when Meta's 24-hour window closes (null for comments). */
  closesAt: string | null;
  /** Waggle's reply, ready to send; null while it isn't written or Waggle needs the owner. */
  draft: { draftId: string; body: string } | null;
  /** Waggle couldn't answer from what it knows: the owner is asked first. */
  needsYou: boolean;
  /** Not drafted yet (pulled past the first 20): written when it's shown. */
  notDrafted: boolean;
  /** Its reply is being written now (the chat waits for it). */
  writing: boolean;
  /** Where it came in ("instagram"). */
  platform: string;
}

interface RawItem {
  id: string;
  kind: string;
  author_name: string | null;
  text: string;
  received_at: string;
  status: string;
  last_customer_at: string | null;
  platform: string;
}

/** Pure: when a DM can no longer be answered (24 h after the customer's last message). */
export function closesAt(item: Pick<RawItem, "kind" | "received_at" | "last_customer_at">) {
  if (item.kind !== "dm") return null;
  const last = item.last_customer_at ?? item.received_at;
  return new Date(new Date(last).getTime() + DAY_MS).toISOString();
}

/**
 * Pure: the order to answer them in. DMs that close soonest first (they're lost after 24 h), then
 * comments, newest first. DMs already past their window are left out (they can't be sent).
 */
export function orderQueue<T extends { kind: string; receivedAt: string; closesAt: string | null }>(
  items: readonly T[],
  now: Date,
): T[] {
  const open = items.filter((i) => i.kind !== "dm" || (i.closesAt && new Date(i.closesAt) > now));
  return [...open].sort((a, b) => {
    if (a.kind === "dm" && b.kind !== "dm") return -1;
    if (b.kind === "dm" && a.kind !== "dm") return 1;
    if (a.kind === "dm" && b.kind === "dm") return (a.closesAt ?? "") < (b.closesAt ?? "") ? -1 : 1;
    return a.receivedAt < b.receivedAt ? 1 : -1;
  });
}

async function openItems(db: ServiceClient, tenantId: string): Promise<RawItem[]> {
  const { data, error } = await db
    .from("inbound_items")
    .select(
      "id, kind, author_name, text, received_at, status, conversations(last_customer_message_at), social_accounts(platform)",
    )
    .eq("tenant_id", tenantId)
    .in("status", [...OPEN])
    .in("kind", ["dm", "comment"])
    .order("received_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(`answer queue lookup failed: ${error.message}`);
  return (data ?? []).map((r) => {
    const conv = r.conversations as { last_customer_message_at: string | null } | null;
    const account = r.social_accounts as { platform: string } | null;
    return {
      id: r.id,
      kind: r.kind,
      author_name: r.author_name,
      text: r.text,
      received_at: r.received_at,
      status: r.status,
      last_customer_at: conv?.last_customer_message_at ?? null,
      platform: account?.platform ?? "",
    };
  });
}

/**
 * Everything waiting to be answered now, in the order to answer it. `platform`: only what came in
 * there (a platform just connected after the card, approved 2 Dec).
 */
export async function loadAnswerQueue(
  db: ServiceClient,
  tenantId: string,
  now: Date,
  platform: string | null = null,
): Promise<QueueItem[]> {
  const all = await openItems(db, tenantId);
  const raw = platform ? all.filter((r) => r.platform === platform) : all;
  const ids = raw.map((r) => r.id);
  const { data: drafts } = ids.length
    ? await db
        .from("drafts")
        .select("id, item_id, body, needs_human, created_at")
        .in("item_id", ids)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
    : { data: [] as { id: string; item_id: string; body: string; needs_human: boolean }[] };
  const draftOf = new Map<string, { id: string; body: string; needs_human: boolean }>();
  for (const d of drafts ?? []) if (!draftOf.has(d.item_id)) draftOf.set(d.item_id, d);
  const items: QueueItem[] = raw.map((r) => {
    const d = draftOf.get(r.id);
    const needsYou = r.status === "escalated" || !!d?.needs_human;
    return {
      itemId: r.id,
      kind: r.kind === "dm" ? "dm" : "comment",
      author: r.author_name?.trim() || "A customer",
      text: r.text,
      receivedAt: r.received_at,
      closesAt: closesAt(r),
      draft:
        d && !d.needs_human && r.status === "awaiting_approval"
          ? { draftId: d.id, body: d.body }
          : null,
      needsYou,
      notDrafted: r.status === "awaiting_draft",
      writing: WRITING.has(r.status),
      platform: r.platform,
    };
  });
  return orderQueue(items, now).slice(0, QUEUE_MAX);
}

export interface ReturnFacts {
  closeToday: number;
  commentsOpen: number;
  /** DMs whose 24 hours ran out since the last visit, never answered. */
  lockedSince: number;
  /** What Waggle answered since the last visit (newest first). */
  answered: { author: string; text: string; sentAt: string }[];
  answeredCount: number;
  /** Messages that came in since the last visit and still wait (board "The Free flow", 12). */
  newSince: number;
  /** Of those, how many have Waggle's reply ready for an OK. */
  newDrafted: number;
  /** Who was lost since the last visit (first names, newest first, up to 3). */
  lostNames: string[];
  /** DMs that can still be answered, closing soonest first (up to 3). */
  closeSoon: { author: string; hours: number }[];
  /** What's waiting, one group per platform (What's waiting's rows, approved 2 Dec). */
  groups: WaitingGroup[];
}

export interface WaitingGroup {
  platform: string;
  /** DMs that can still be answered. */
  dms: number;
  /** The soonest to close (up to 2): "Carlo in 3 h". */
  closeSoon: { author: string; hours: number }[];
  comments: number;
}

/**
 * Pure: what's waiting per platform, the platform with the soonest-closing DM first, then by how
 * much waits. DMs past their 24 hours are left out (they're lost, said on their own row).
 */
export function waitingGroups(
  items: readonly { platform: string; kind: string; author: string; closesAt: string | null }[],
  now: Date,
): WaitingGroup[] {
  const by = new Map<string, { dms: { author: string; closes: number }[]; comments: number }>();
  for (const i of items) {
    const g = by.get(i.platform) ?? { dms: [], comments: 0 };
    by.set(i.platform, g);
    if (i.kind === "comment") g.comments += 1;
    else if (i.kind === "dm" && i.closesAt && new Date(i.closesAt) > now) {
      g.dms.push({ author: i.author.split(" ")[0]!, closes: new Date(i.closesAt).getTime() });
    }
  }
  return [...by.entries()]
    .map(([platform, g]) => {
      const dms = [...g.dms].sort((a, b) => a.closes - b.closes);
      return {
        platform,
        dms: dms.length,
        soonest: dms[0]?.closes ?? Infinity,
        closeSoon: dms.slice(0, 2).map((d) => ({
          author: d.author,
          hours: Math.max(1, Math.ceil((d.closes - now.getTime()) / 3_600_000)),
        })),
        comments: g.comments,
      };
    })
    .filter((g) => g.dms + g.comments > 0)
    .sort((a, b) => a.soonest - b.soonest || b.dms + b.comments - (a.dms + a.comments))
    .map((g) => ({
      platform: g.platform,
      dms: g.dms,
      closeSoon: g.closeSoon,
      comments: g.comments,
    }));
}

/** Return visit (Free owners): what's waiting now and what Waggle answered since `since`. */
export async function loadReturnFacts(
  db: ServiceClient,
  tenantId: string,
  since: Date,
  now: Date,
): Promise<ReturnFacts> {
  const raw = await openItems(db, tenantId);
  const groups = waitingGroups(
    raw.map((r) => ({
      platform: r.platform,
      kind: r.kind,
      author: r.author_name?.trim() || "A customer",
      closesAt: closesAt(r),
    })),
    now,
  );
  let closeToday = 0;
  let commentsOpen = 0;
  let lockedSince = 0;
  let newSince = 0;
  let newDrafted = 0;
  const lostNames: string[] = [];
  const open: { author: string; closes: number }[] = [];
  const first = (r: RawItem) => (r.author_name?.trim() || "A customer").split(" ")[0]!;
  for (const r of raw) {
    const fresh = new Date(r.received_at) > since;
    if (r.kind === "comment") {
      commentsOpen += 1;
      if (fresh) {
        newSince += 1;
        if (r.status === "awaiting_approval") newDrafted += 1;
      }
      continue;
    }
    const closes = new Date(closesAt(r) as string);
    if (closes > now) {
      closeToday += 1;
      open.push({ author: first(r), closes: closes.getTime() });
      if (fresh) {
        newSince += 1;
        if (r.status === "awaiting_approval") newDrafted += 1;
      }
    } else if (closes > since) {
      lockedSince += 1;
      if (lostNames.length < 3) lostNames.push(first(r));
    }
  }
  const closeSoon = open
    .sort((a, b) => a.closes - b.closes)
    .slice(0, 3)
    .map((o) => ({
      author: o.author,
      hours: Math.max(1, Math.ceil((o.closes - now.getTime()) / 3_600_000)),
    }));
  const { data: sent, count } = await db
    .from("drafts")
    .select("sent_at, inbound_items(author_name, text)", { count: "exact" })
    .eq("tenant_id", tenantId)
    .eq("status", "sent")
    .gt("sent_at", since.toISOString())
    .order("sent_at", { ascending: false })
    .limit(5);
  const answered = (sent ?? []).map((s) => {
    const it = s.inbound_items as { author_name: string | null; text: string } | null;
    return {
      author: it?.author_name?.trim() || "A customer",
      text: it?.text ?? "",
      sentAt: s.sent_at as string,
    };
  });
  return {
    closeToday,
    commentsOpen,
    lockedSince,
    answered,
    answeredCount: count ?? answered.length,
    newSince,
    newDrafted,
    lostNames,
    closeSoon,
    groups,
  };
}

export type ReturnLook = "away" | "same_day" | "caught_up";

/** Under 2 hours since the last visit it's the same sitting: no "since" line. */
export const SAME_DAY_MS = 2 * 60 * 60 * 1000;

/**
 * Pure: which coming-back look (board "The Free flow, screen by screen", 12, approved 2 Dec).
 * Nothing waiting and nothing lost: all caught up. Back within 2 hours: the same sitting. Else:
 * "While you were away".
 */
export function returnLook(
  f: Pick<ReturnFacts, "closeToday" | "commentsOpen" | "lockedSince">,
  since: Date,
  now: Date,
): ReturnLook {
  if (f.closeToday + f.commentsOpen === 0 && f.lockedSince === 0) return "caught_up";
  return now.getTime() - since.getTime() < SAME_DAY_MS ? "same_day" : "away";
}

/** Pure: "Tom, Bea, +1" from up to 3 names and the full count. */
export function namesLine(names: readonly string[], count: number): string {
  const shown = names.slice(0, 2);
  const more = count - shown.length;
  return [...shown, ...(more > 0 ? [`+${more}`] : [])].join(", ");
}

/** Pure: "Since your last visit Waggle answered 4 people: Tom, Bea, Carlo +1". */
export function answeredSinceLine(
  f: Pick<ReturnFacts, "answered" | "answeredCount">,
): string | null {
  if (f.answeredCount === 0) return null;
  const names = [...new Set(f.answered.map((a) => a.author.split(" ")[0]))].slice(0, 3);
  const more = f.answeredCount - names.length;
  const people = f.answeredCount === 1 ? "1 person" : `${f.answeredCount} people`;
  return `Since your last visit Waggle answered ${people}: ${names.join(", ")}${more > 0 ? ` +${more}` : ""}`;
}
