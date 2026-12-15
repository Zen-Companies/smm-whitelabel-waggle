import { z } from "zod";
import { KB_CONTENT_MAX, KB_TITLE_MAX } from "./limits";

// Delete topic, undoable in place (HIG board "5 · Teach Waggle → Business info", approved 8 Dec).
// The topic is deleted at once (so closing the page never leaves it half-done); for a few seconds
// the list shows `Deleted "<topic>". Undo` in its row's place, and Undo puts the same topic back
// (same id, so its place and usage counts return). Pure: no I/O.

/** How long the undo line stays (design.md §5: a few seconds). */
export const UNDO_DELETE_MS = 6_000;

/** The server accepts an Undo this long after the delete (the screen offers it for 6 s). */
export const RESTORE_WINDOW_MS = 10 * 60_000;

/** What the delete hands back so Undo can put the topic back exactly. */
export const deletedTopicSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1).max(KB_TITLE_MAX),
  content: z.string().min(1).max(KB_CONTENT_MAX),
  createdAt: z.iso.datetime({ offset: true }),
  needsCheck: z.boolean(),
  foundKind: z.enum(["price", "hours", "address", "contact", "answer"]).nullable(),
  foundSource: z
    .enum([
      "facebook_page",
      "instagram_profile",
      "post_caption",
      "google_listing",
      "website",
      "owner_demo",
    ])
    .nullable(),
  /** Where on the web (website facts, 10 Dec). Older deletes don't have it. */
  foundUrl: z.string().max(500).nullable().optional(),
  foundCatchUpId: z.uuid().nullable(),
  checkedAt: z.iso.datetime({ offset: true }).nullable(),
  checkedBy: z.uuid().nullable(),
});
export type DeletedTopic = z.infer<typeof deletedTopicSchema>;

/** The kb_entries row the delete returned, in the shape Undo sends back. */
export function toDeletedTopic(row: {
  id: string;
  title: string;
  content: string;
  created_at: string;
  needs_check: boolean;
  found_kind: string | null;
  found_source: string | null;
  found_catch_up_id: string | null;
  found_url?: string | null;
  checked_at: string | null;
  checked_by: string | null;
}): DeletedTopic {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    createdAt: row.created_at,
    needsCheck: row.needs_check,
    foundKind: row.found_kind as DeletedTopic["foundKind"],
    foundSource: row.found_source as DeletedTopic["foundSource"],
    foundCatchUpId: row.found_catch_up_id,
    foundUrl: row.found_url ?? null,
    checkedAt: row.checked_at,
    checkedBy: row.checked_by,
  };
}

/** The approved undo line, without its button. */
export function deletedLine(title: string): string {
  return `Deleted "${title}".`;
}

/**
 * Where the undo line goes in the topic list (ordered by created_at): the deleted topic's own
 * place. Null when it shouldn't show: the topic is back in the list (restored) or the time is up.
 */
export function undoRowIndex(
  rows: { id: string; createdAt: string }[],
  deleted: { id: string; createdAt: string; deletedAt: number },
  now: number,
): number | null {
  if (now - deleted.deletedAt >= UNDO_DELETE_MS) return null;
  if (rows.some((r) => r.id === deleted.id)) return null;
  const at = Date.parse(deleted.createdAt);
  const index = rows.findIndex((r) => Date.parse(r.createdAt) > at);
  return index === -1 ? rows.length : index;
}
