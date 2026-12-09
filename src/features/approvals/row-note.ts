import type { InboxEntry } from "./inbox-data";
import { needsOwner, responseTime } from "./inbox-data";
import { platformLabel } from "@/lib/social/platforms";

/** The icon at the start of a row's third line (design.md §1 rule 4). */
export type RowTone = "lead" | "complaint" | "info" | "done" | "none" | "busy";

export interface RowNote {
  tone: RowTone;
  /** A word in color before the text ("Lead", "Complaint"). */
  label?: string;
  text: string;
}

/**
 * Pure: a list row's third line, "what happens next", in plain words (design.md §1 rules 4, 9).
 */
export function rowNote(entry: InboxEntry & { status: string }): RowNote {
  const lead = entry.category === "lead";
  const platform = platformLabel(entry.platform);
  // T41: a comment answered in the commenter's DMs.
  const viaDm = entry.kind === "comment" && entry.draft?.replyVia === "dm";
  // T40: a comment hidden on its post, whoever hid it.
  if (entry.hiddenOnPlatformAt && (entry.status === "ignored" || entry.status === "handled")) {
    return { tone: "none", text: `Hidden on ${platform}` };
  }
  // T42: a review says so, with whether they recommend the business (Facebook) or its stars.
  if (
    entry.kind === "review" &&
    (entry.status === "awaiting_approval" || entry.status === "escalated")
  ) {
    // T61: a Google review shows its stars instead.
    const rating = entry.reviewRating ?? null;
    const rec =
      rating !== null
        ? `${"★".repeat(rating)}${"☆".repeat(5 - rating)}`
        : entry.reviewRecommends === false
          ? "doesn't recommend"
          : entry.reviewRecommends === true
            ? "recommends"
            : null;
    const next =
      entry.status === "awaiting_approval"
        ? "reply ready"
        : entry.draft?.needsHuman
          ? "not in your business info"
          : "for you to answer";
    return {
      tone:
        entry.reviewRecommends === false || (rating !== null && rating <= 2) ? "complaint" : "none",
      label: "Review",
      text: rec ? `${rec} · ${next}` : next,
    };
  }
  // T65: the owner answered on the platform before Waggle sent anything.
  if (entry.status === "handled" && entry.answeredOnPlatformAt) {
    return { tone: "done", text: `You replied on ${platform}` };
  }
  switch (entry.status) {
    case "awaiting_approval":
      // 2 Dec: a complaint's suggested reply still reads as a complaint, waiting on the owner.
      if (entry.category === "complaint") {
        return { tone: "complaint", label: "Complaint", text: "reply ready for your OK" };
      }
      return lead
        ? { tone: "lead", label: "Lead", text: viaDm ? "reply ready, in DM" : "reply ready" }
        : { tone: "none", text: viaDm ? "Reply ready to send in DM" : "Reply ready to send" };
    case "escalated":
      if (entry.category === "spam" && entry.kind === "comment") {
        return { tone: "none", text: "Looks like spam: hide it" };
      }
      if (entry.category === "complaint") {
        return { tone: "complaint", label: "Complaint", text: "for you to answer" };
      }
      if (entry.draft?.needsHuman) {
        return lead
          ? { tone: "lead", label: "Lead", text: "not in your business info" }
          : { tone: "info", text: "Not in your business info" };
      }
      return lead
        ? { tone: "lead", label: "Lead", text: "for you to answer" }
        : { tone: "none", text: "For you to answer" };
    // Still being read or answered (4 Dec): the row stays in For you and says so.
    case "new":
      return { tone: "busy", text: "Waggle is reading it…" };
    case "classified":
      return { tone: "busy", text: "Waggle is writing a reply…" };
    case "drafted":
      return { tone: "busy", text: "Waggle is checking the reply…" };
    case "failed":
      // Only a reply that existed "couldn't be sent" (4 Dec); otherwise say which step failed.
      if (entry.draft) return { tone: "complaint", text: "Couldn't be sent" };
      return { tone: "complaint", text: entry.category ? "No reply written" : "Couldn't read" };
    case "sending":
      return { tone: "none", text: "Sending now" };
    case "sent": {
      const sentAt = entry.draft?.sentAt;
      const by = entry.draft && !entry.draft.decidedByOwner ? "Waggle" : "you";
      if (viaDm) return { tone: "done", text: `Replied in DM by ${by}` };
      return {
        tone: "done",
        text: sentAt
          ? `Answered by ${by} in ${responseTime(entry.receivedAt, sentAt).replace(/(\d)([a-z])$/, "$1 $2")}`
          : `Answered by ${by}`,
      };
    }
    case "ignored":
      // Ignore a person (9 Dec): hidden because the owner ignores them.
      if (entry.ignoredPerson) return { tone: "none", text: "Ignored person" };
      return { tone: "none", text: "Ignored: looked like spam" };
    case "handled":
      return { tone: "done", text: "Handled by you" };
    case "rejected":
      return { tone: "none", text: "You chose not to reply" };
    default:
      return { tone: "none", text: "Being sorted" };
  }
}

/**
 * Pure: the honeycomb state on a row's third line (Inbox polish, approved 16 Nov): red for
 * complaints and failures, full for leads and replies that went out, half while it waits on the
 * owner, empty for the rest.
 */
export function rowState(
  status: string,
  tone: RowTone,
): "needs" | "attention" | "waiting" | "working" | "off" | "busy" {
  if (tone === "busy") return "busy";
  // A send that failed is an error: red, whatever the message is.
  if (status === "failed") return "needs";
  // A complaint is a person who needs the owner, not an error: honey (HIG pass part 2, 8 Dec).
  if (tone === "complaint") return "attention";
  if (tone === "lead" || tone === "done") return "working";
  if (needsOwner(status) || status === "sending") return "waiting";
  return "off";
}
