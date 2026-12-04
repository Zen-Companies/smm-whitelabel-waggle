import type { Plan } from "./plans";

// Combined onboarding, part 4 (decision 6, approved 5 Dec; QUIET_PATH_ENABLED). Pure: what Free
// shows locked in place, each with a link to the plan page (no toasts). Free answers (Waggle
// writes, the owner taps send, the plan's replies a month) and posts by hand to its 1 account;
// these stay with Solo. Read from the plans config (Staff → Plans may change Free's features).

export type SoloLockKey = "autoReply" | "everywhere" | "scheduling";

export interface SoloLock {
  key: SoloLockKey;
  title: string;
  line: string;
}

const LOCKS: Record<SoloLockKey, SoloLock> = {
  autoReply: {
    key: "autoReply",
    title: "Auto-reply",
    line: "Answers the easy ones while you work",
  },
  everywhere: {
    key: "everywhere",
    title: "One post, every account",
    line: "Write it once, schedule it everywhere",
  },
  scheduling: {
    key: "scheduling",
    title: "Scheduled posts",
    line: "Posts go out on their own, at your best hours",
  },
};

/**
 * Walter's "On Solo" rows on the Free home: Auto-reply when the plan has none, One post, every
 * account when it has 1 account. Scheduling is said by the One post row (Walter's two rows).
 */
export function soloLocks(plan: Pick<Plan, "accounts" | "features">): SoloLock[] {
  return [
    ...(plan.features.autoReply ? [] : [LOCKS.autoReply]),
    ...(plan.accounts > 1 ? [] : [LOCKS.everywhere]),
  ];
}

/** The lock for one place in the app (the composer's When, Settings → Replies…). */
export const soloLock = (key: SoloLockKey): SoloLock => LOCKS[key];
