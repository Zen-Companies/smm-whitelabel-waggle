// Combined onboarding, part 4 (decision 6, approved 5 Dec). Pure: what a Free owner may do in the
// Posts composer. Free posts now, by hand, to its 1 account; scheduling (a time, the next free
// slot, a repeat) and posting to more than one account stay with Solo. Said plainly, in place.

export const FREE_SCHEDULE_LINE = "On Free, posts go out now, by hand. Scheduling comes with Solo.";
export const FREE_ACCOUNTS_LINE =
  "On Free, a post goes to your 1 account. Posting everywhere comes with Solo.";

export interface FreePostInput {
  /** The organization is on Free (plan limits on). */
  onFree: boolean;
  when: "now" | "later" | "queue";
  /** Accounts the post goes to. */
  accounts: number;
  /** A repeat was asked for. */
  repeat?: boolean;
  /** Saving changes to (or moving) a planned post: always a time. */
  planned?: boolean;
}

/** Null when the post may go; otherwise the plain reason and the field it belongs to. */
export function freePostProblem(
  input: FreePostInput,
): { error: string; field: "when" | "accounts" } | null {
  if (!input.onFree) return null;
  if (input.planned || input.repeat || input.when !== "now") {
    return { error: FREE_SCHEDULE_LINE, field: "when" };
  }
  if (input.accounts > 1) return { error: FREE_ACCOUNTS_LINE, field: "accounts" };
  return null;
}
