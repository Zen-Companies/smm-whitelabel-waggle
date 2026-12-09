// Why a message came to the owner, as a chip (design "Inbox: approve in one tap", T71/T72): one
// short label on held messages (Today and the Inbox), and the tag over a reply waiting for
// approval with the reason it waited.

/** The chip on a message only the owner can answer: why it came to them, in plain words. */
export type ReasonChip =
  | "Upset customer"
  | "Couldn't send"
  | "Couldn't read"
  | "No reply written"
  | "Missed call"
  | "Voicemail"
  | "Not in your answers"
  | "Sent a photo"
  | "Not sure what they want"
  | "Wants to buy or book"
  | "For you";

export function reasonChip(entry: {
  status: string;
  kind: string;
  text: string;
  category: string | null;
  reviewRating?: number | null;
  reviewRecommends?: boolean | null;
  call?: { voicemail: boolean } | null;
  draft: { needsHuman: boolean } | null;
}): ReasonChip {
  // No reply ever existed: Waggle couldn't read or answer it (3 Dec), not a failed send.
  // Sorted (has a category) but no reply: Waggle couldn't write one (4 Dec).
  if (entry.status === "failed") {
    return entry.draft ? "Couldn't send" : entry.category ? "No reply written" : "Couldn't read";
  }
  if (entry.kind === "call") return entry.call?.voicemail ? "Voicemail" : "Missed call";
  const badReview =
    entry.kind === "review" &&
    ((entry.reviewRating != null && entry.reviewRating <= 2) || entry.reviewRecommends === false);
  if (entry.category === "complaint" || badReview) return "Upset customer";
  if (entry.draft?.needsHuman) return "Not in your answers";
  if (!entry.text.trim()) return "Sent a photo";
  if (entry.category === "unclear") return "Not sure what they want";
  if (entry.category === "lead") return "Wants to buy or book";
  return "For you";
}

/**
 * How a chip looks (HIG part 2, decided 8 Dec): red only for a real error ("Couldn't send"); an
 * upset customer or a bad review is honey (it matters, but a mood isn't an error); the rest calm.
 */
export type ChipTone = "error" | "attention" | "calm";

export function chipTone(chip: string): ChipTone {
  if (chip === "Couldn't send") return "error";
  if (chip === "Upset customer" || chip === "Unhappy review") return "attention";
  return "calm";
}

/** The chip's colours for each tone (tokens only). */
export const CHIP_TONE_CLASS: Record<ChipTone, string> = {
  error: "bg-danger-soft text-danger",
  attention: "bg-honey-tint text-honey-text",
  calm: "bg-subtle text-ink-2",
};

/**
 * Over a reply waiting for approval: what kind of message it is, and why it waited ("New lead ·
 * You asked to check these first."). Replies wait because the owner chose to check that kind.
 */
export function draftReason(entry: {
  kind: string;
  category: string | null;
  reviewRating?: number | null;
  reviewRecommends?: boolean | null;
}): { tag: string; why: string; urgent: boolean } {
  if (entry.kind === "review") {
    const bad =
      (entry.reviewRating != null && entry.reviewRating <= 2) || entry.reviewRecommends === false;
    return {
      tag: bad ? "Unhappy review" : "Review",
      why: "Replies to reviews are public, so you always check them first.",
      urgent: bad,
    };
  }
  const tag =
    entry.category === "lead"
      ? "New lead"
      : entry.category === "complaint"
        ? "Upset customer"
        : entry.category === "faq"
          ? "Question"
          : entry.category === "unclear"
            ? "Not sure"
            : "Reply ready";
  return {
    tag,
    // 2 Dec: complaints and unclear messages never go out on their own, whatever the mode.
    why:
      entry.category === "complaint" || entry.category === "unclear"
        ? "Waggle never sends these on its own."
        : "You asked to check these first.",
    urgent: entry.category === "complaint",
  };
}
