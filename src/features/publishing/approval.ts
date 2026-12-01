import { z } from "zod";
import { can, type OrgRole } from "@/features/orgs/client";

// Drafts and approval (Posts Round 5, part 2; board "Posts Round 5" section 3, approved 27 Nov).
// Pure: who needs an OK, which status a post moves to, what happens when its time has passed,
// and the words the Editor and the Owner see.
//
// Approval is for the Editor role only (the `member` role): Owners and Admins post directly.
// There's no switch to make every post need an OK.

/** Statuses Waggle keeps to itself: never handed to the platforms. */
export const HELD_STATUSES = ["draft", "waiting_approval", "sent_back"] as const;
export type HeldStatus = (typeof HELD_STATUSES)[number];

export function isHeld(status: string): status is HeldStatus {
  return (HELD_STATUSES as readonly string[]).includes(status);
}

/** A role that writes posts but whose posts wait for an Owner or Admin (the Editor). */
export function needsApproval(role: OrgRole | null | undefined): boolean {
  return can(role, "posts.write") && !can(role, "posts.publish");
}

export type ApprovalStep = "save_draft" | "submit" | "approve" | "send_back" | "delete";

/**
 * Where a post goes on a step, or null when the step doesn't apply from there. `from` is null for
 * a post not saved yet. Approve hands the post to the normal publish path (`queued`); delete
 * removes the row (only a post Waggle kept to itself).
 */
export function nextStatus(
  from: string | null,
  step: ApprovalStep,
): HeldStatus | "queued" | "deleted" | null {
  switch (step) {
    case "save_draft":
      return from === null || from === "draft" ? "draft" : null;
    case "submit":
      return from === null || isHeld(from) ? "waiting_approval" : null;
    case "approve":
      return from === "waiting_approval" ? "queued" : null;
    case "send_back":
      return from === "waiting_approval" ? "sent_back" : null;
    case "delete":
      return from !== null && isHeld(from) ? "deleted" : null;
  }
}

/**
 * Who may change, send or delete a draft or a held post: whoever made it, and Owners and Admins.
 * Everyone who can post sees the brand's drafts.
 */
export function canChangeHeld(
  viewer: { role: OrgRole | null | undefined; userId: string },
  post: { created_by: string | null; submitted_by?: string | null },
): boolean {
  if (can(viewer.role, "posts.approve")) return true;
  if (!can(viewer.role, "posts.write")) return false;
  return post.created_by === viewer.userId || post.submitted_by === viewer.userId;
}

/** The same 5 minutes ahead every scheduled post needs. */
const MIN_AHEAD_MS = 5 * 60_000;

export type ApproveTiming =
  | { kind: "now" }
  | { kind: "queue" }
  | { kind: "at"; at: Date }
  /** The picked time has passed: ask "Post now or pick a new time" (a repeat: a new time only). */
  | { kind: "passed"; canPostNow: boolean };

/**
 * When an approved post goes out. The Editor's own choice when it still works: now, the next free
 * time, or the time they picked. A picked time that has passed (or is under 5 minutes away) is
 * never posted on its own: the Owner chooses. A repeating post needs a time, so only a new one.
 */
export function approveTiming(
  post: { scheduled_for: string | null; queued: boolean; repeats: boolean },
  now: Date,
): ApproveTiming {
  if (post.queued) return { kind: "queue" };
  if (!post.scheduled_for)
    return post.repeats ? { kind: "passed", canPostNow: false } : { kind: "now" };
  const at = new Date(post.scheduled_for);
  if (at.getTime() >= now.getTime() + MIN_AHEAD_MS) return { kind: "at", at };
  return { kind: "passed", canPostNow: !post.repeats };
}

/** "Maya", "Maya and Sam", "Maya, Sam and Lee". */
export function nameList(names: string[]): string {
  const unique = [...new Set(names.filter(Boolean))];
  if (unique.length <= 1) return unique[0] ?? "";
  return `${unique.slice(0, -1).join(", ")} and ${unique[unique.length - 1]}`;
}

/** A person's first name, else the part of their email before the @. */
export function personName(fullName: string | null | undefined, email?: string | null): string {
  const first = fullName?.trim().split(/\s+/)[0];
  if (first) return first;
  return email?.split("@")[0] ?? "";
}

/** What the Editor sees in place after Schedule / Post now (board section 3). */
export function sentForApprovalLine(approvers: string[], when: "at" | "now" | "queue"): string {
  const who = approvers.length ? nameList(approvers.slice(0, 3)) : "An Owner or Admin";
  const more = approvers.length > 3 ? ` and ${approvers.length - 3} more` : "";
  const after =
    when === "now"
      ? "It goes out as soon as it's approved."
      : when === "queue"
        ? "It goes in your next free posting time once approved."
        : "It goes out at the time you picked once approved.";
  return `Sent for approval. ${who}${more} ${approvers.length > 1 ? "get" : "gets"} it on Today and by email. ${after}`;
}

/** The post's first line, short enough for a card or an email subject. */
export function postTitle(content: string, max = 60): string {
  const line =
    content
      .split("\n")
      .find((l) => l.trim())
      ?.trim() ?? "";
  if (!line) return "a photo post";
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** "Jonah wants to post "New winter menu is here" · Fri 9:00 AM · Instagram, Facebook". */
export function approvalCardLine(input: {
  author: string;
  content: string;
  when: string;
  platforms: string[];
}): string {
  const parts = [
    `${input.author || "A teammate"} wants to post "${postTitle(input.content)}"`,
    input.when,
    [...new Set(input.platforms)].join(", "),
  ].filter(Boolean);
  return parts.join(" · ");
}

/** A held post's state in owner words (the calendar chip, the list, the panel). */
export function heldWord(status: HeldStatus): string {
  return status === "draft"
    ? "Draft"
    : status === "waiting_approval"
      ? "Waiting for approval"
      : "Sent back";
}

/** "Send back with a note": the note is short. */
export const NOTE_MAX = 500;

/** The composer's Repeat choice kept on a draft or a waiting post until it's approved. */
export const repeatPlanSchema = z.object({
  every: z.enum(["day", "week", "month"]),
  ends: z.enum(["never", "on", "after"]),
  endDate: z.iso.date().nullish(),
  count: z.number().int().min(2).max(366).nullish(),
  timeZone: z.string().max(64),
});
export type RepeatPlan = z.infer<typeof repeatPlanSchema>;

export function parseRepeatPlan(value: unknown): RepeatPlan | null {
  const r = repeatPlanSchema.safeParse(value);
  return r.success ? r.data : null;
}
