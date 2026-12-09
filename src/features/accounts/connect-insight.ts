// What happens after the tap (owner's request, 8 Dec). Pure: no I/O.
//
// - Came back: the Waggle page becomes visible again (or the app is reopened) while the try is
//   still open with nothing back. Recorded once per try (came_back_at, away_ms); the 2-hour sweep
//   still decides abandoned.
// - What happened?: on that come-back the owner can say why, in place by the Connect button.
// - Where the tap came from (origin_screen) and the stuck rule staff and the CRM use.

import { z } from "zod";
import { CONNECT_ABANDON_AFTER_MS } from "./connect-trace";

/** A come-back sooner than this after the tap is the page itself still leaving: ignored. */
export const CAME_BACK_MIN_MS = 2000;

/** The owner's answers to "What happened?", in the order shown. */
export const OWNER_REASONS = [
  "closed",
  "error",
  "no_business_account",
  "couldnt_log_in",
  "other",
] as const;
export type OwnerReason = (typeof OWNER_REASONS)[number];

/** The chips' words (owner-facing). */
export const OWNER_REASON_LABEL: Record<OwnerReason, string> = {
  closed: "I closed it",
  error: "It showed an error",
  no_business_account: "I don't have a business account or Page",
  couldnt_log_in: "I couldn't log in",
  other: "Something else",
};

export const isOwnerReason = (v: unknown): v is OwnerReason =>
  typeof v === "string" && (OWNER_REASONS as readonly string[]).includes(v);

export const OWNER_NOTE_MAX = 200;

/** "What happened?": checked on the server. The note is kept only with "Something else". */
export const ownerReasonSchema = z
  .object({
    attemptId: z.string().uuid(),
    reason: z.enum(OWNER_REASONS),
    note: z
      .string()
      .max(OWNER_NOTE_MAX * 2)
      .optional()
      .transform((v) => {
        // Control characters out, spaces squeezed, then the 200-character cap.
        const t = v
          ?.replace(/[\u0000-\u001f\u007f]+/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        return t ? t.slice(0, OWNER_NOTE_MAX) : null;
      }),
  })
  .transform((v) => ({ ...v, note: v.reason === "other" ? v.note : null }));
export type OwnerReasonInput = z.output<typeof ownerReasonSchema>;

/** A platform id as connect_attempts stores it. */
export const platformIdSchema = z.string().regex(/^[a-z0-9_]{1,40}$/);

/** The try as the come-back looks at it. */
export interface ComeBackTry {
  startedAt: string;
  outcome: string | null;
  returnedAt: string | null;
  cameBackAt: string | null;
}

/**
 * Pure: whether this come-back is recorded on the try, and how long they were away. Only a try
 * still open (no outcome, nothing back), not yet marked as came back, at least 2 seconds and under
 * 2 hours old (after that the sweep has the say).
 */
export function comeBackDecision(
  t: ComeBackTry,
  now: Date,
): { record: true; awayMs: number } | { record: false } {
  if (t.outcome !== null || t.returnedAt !== null || t.cameBackAt !== null)
    return { record: false };
  const started = Date.parse(t.startedAt);
  if (Number.isNaN(started)) return { record: false };
  const awayMs = now.getTime() - started;
  if (awayMs < CAME_BACK_MIN_MS || awayMs >= CONNECT_ABANDON_AFTER_MS) return { record: false };
  return { record: true, awayMs };
}

/** What the browser remembers between the tap and the come-back (localStorage). */
export interface TapMarker {
  platform: string;
  /** Date.now() at the tap. */
  at: number;
}

const markerSchema = z.object({ platform: platformIdSchema, at: z.number().int().nonnegative() });

/** Pure: the stored marker, or null when missing or not ours. */
export function readTapMarker(raw: string | null): TapMarker | null {
  if (!raw) return null;
  try {
    const parsed = markerSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Params that mean this page load is the connect's own return or its error, not a come-back. */
const RETURN_PARAMS = ["connecting", "connected", "connect_error", "error"];

/**
 * A page load with "Before you connect" open (`before`) this soon after the tap is the note itself
 * opening, not a come-back.
 */
export const NOTE_OPEN_MS = 15_000;

/**
 * Pure: what the browser does with the marker now. `trigger`: the page loaded ("load") or became
 * visible again ("visible"). "report": ask the server to record the come-back (then forget the
 * marker). "forget": the try came back through our return address, stopped with an error, or is
 * too old. "wait": too soon (the page is still leaving, or the note just opened).
 */
export function comeBackAction(
  marker: TapMarker | null,
  nowMs: number,
  params: URLSearchParams,
  trigger: "load" | "visible",
): "report" | "forget" | "wait" | "none" {
  if (!marker) return "none";
  if (RETURN_PARAMS.some((p) => params.has(p))) return "forget";
  const age = nowMs - marker.at;
  if (age < 0 || age >= CONNECT_ABANDON_AFTER_MS) return "forget";
  if (age < CAME_BACK_MIN_MS) return "wait";
  if (params.has("before") && trigger === "load" && age < NOTE_OPEN_MS) return "wait";
  return "report";
}

/**
 * Pure: the screen a connect started from, from its origin path (the checked `back`), e.g.
 * "setup_connect" (setup's Connect step), "next_account" (after the first account),
 * "settings_accounts", "today".
 */
export function originScreen(origin: string | null | undefined): string | null {
  if (!origin) return null;
  const path = origin.split(/[?#]/)[0]!.replace(/\/+$/, "");
  if (path === "/connect") return "setup_connect";
  if (path === "/setup/connected") return "next_account";
  if (path === "/setup") return "setup_step2";
  const name = path
    .replace(/^\//, "")
    .replace(/[/-]+/g, "_")
    .replace(/[^a-z0-9_]/gi, "")
    .toLowerCase();
  return name ? name.slice(0, 40) : null;
}

// ── Stuck on a platform ─────────────────────────────────────────────────────────────────────────

export const STUCK_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const STUCK_MIN_TRIES = 2;

export interface StuckTry {
  platform: string;
  startedAt: string;
  outcome: string | null;
  returnedAt: string | null;
  cameBackAt: string | null;
  ownerReason: string | null;
}

export interface Stuck {
  platform: string;
  /** Tries that never finished (abandoned, or came back without finishing) since the last success. */
  tries: number;
  /** Of those, how many came back to Waggle without finishing. */
  cameBack: number;
  /** The owner's answers, newest first, once each. */
  reasons: OwnerReason[];
  lastStartedAt: string;
}

/** A try that left for the sign-in and never finished it. */
const unfinished = (t: StuckTry): boolean =>
  t.returnedAt === null &&
  t.outcome !== "connected" &&
  (t.outcome === "abandoned" || t.cameBackAt !== null);

/**
 * Pure: the platforms a business is stuck on: 2 or more tries in the last 7 days that were
 * abandoned or came back without finishing, with no success after them, and the platform not
 * connected now. Newest first.
 */
export function stuckPlatforms(
  tries: readonly StuckTry[],
  now: Date,
  connected: readonly string[] = [],
): Stuck[] {
  const since = now.getTime() - STUCK_WINDOW_MS;
  const byPlatform = new Map<string, StuckTry[]>();
  for (const t of tries) {
    if (Number.isNaN(Date.parse(t.startedAt))) continue;
    byPlatform.set(t.platform, [...(byPlatform.get(t.platform) ?? []), t]);
  }
  const out: Stuck[] = [];
  for (const [platform, list] of byPlatform) {
    if (connected.includes(platform)) continue;
    const sorted = [...list].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
    const lastOk = sorted.reduce(
      (m, t) => (t.outcome === "connected" ? Date.parse(t.startedAt) : m),
      -Infinity,
    );
    const counted = sorted.filter((t) => {
      const at = Date.parse(t.startedAt);
      return at > lastOk && at >= since && unfinished(t);
    });
    if (counted.length < STUCK_MIN_TRIES) continue;
    const reasons: OwnerReason[] = [];
    for (const t of [...counted].reverse()) {
      if (isOwnerReason(t.ownerReason) && !reasons.includes(t.ownerReason)) {
        reasons.push(t.ownerReason);
      }
    }
    out.push({
      platform,
      tries: counted.length,
      cameBack: counted.filter((t) => t.cameBackAt !== null).length,
      reasons,
      lastStartedAt: counted[counted.length - 1]!.startedAt,
    });
  }
  return out.sort((a, b) => Date.parse(b.lastStartedAt) - Date.parse(a.lastStartedAt));
}
