// Review fix 7 (15 Dec): a business_listings row can exist before connect (Try it first's
// "Read my website" needs one) without any Google search having run. Pure.

/**
 * Pure: whether this business's Google lookup has happened (or the owner answered, or the connect
 * lookup claimed it). A row made only for a website before connect hasn't.
 */
export function searchedAlready(row: {
  catch_up_id: string | null;
  text_searches: number;
  answered_at: string | null;
}): boolean {
  return row.catch_up_id !== null || row.text_searches > 0 || row.answered_at !== null;
}
