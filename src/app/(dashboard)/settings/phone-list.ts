// Settings on a phone (HIG board "6 · Settings", approved 8 Dec): /settings shows the grouped
// list (You / Organization / Brand, rows with ›); each section opens as its own screen with
// "← Settings" top-left. A computer keeps the side list and shows the default section. Pure.

/**
 * Whether a phone shows the grouped list instead of a section: only on /settings itself with
 * nothing in the query. A connect that comes back to /settings?connected=… (connect-return.ts)
 * still lands on Connected accounts, so the result shows where it happened.
 */
export function phoneShowsList(
  section: string | undefined,
  params: Record<string, string | string[] | undefined>,
): boolean {
  return section === undefined && Object.values(params).every((v) => v === undefined);
}
