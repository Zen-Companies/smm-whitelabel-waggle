// A comment automation's public reply can't be taken off once saved: Zernio's update keeps it
// ("commentReply cannot be cleared", docs.zernio.com/comment-automations/update-comment-automation).
// Staging QA, 10 Dec: removing it in the chat or the form said "saved" while the reply still went
// out. A Waggle draft (off, never turned on) is made again without it; a saved one is refused with
// this line. Pure.

export const PUBLIC_REPLY_STAYS =
  "A public reply can't be taken off a saved automation. Delete this one and make a new one without it.";

/** The saved automation has a public reply and the change would remove it. */
export function dropsPublicReply(
  saved: { commentReply: string | null } | undefined,
  next: { commentReply?: string | null },
): boolean {
  return !!saved?.commentReply?.trim() && !next.commentReply?.trim();
}
