// Quiet accounts (board "Quiet accounts: the whole flow", approved 4 Dec): the 30-day read also
// lists the page's own posts (Zernio's account posts, docs.zernio.com/accounts/get-account-posts:
// newest first, up to 100 a page) for "You posted N times", the 30-day strip and likes and
// comments. Pure, tested.

/** Posts asked for per page (Zernio's maximum). */
export const OWN_POSTS_PAGE = 100;
/** Pages read at most: 300 posts in 30 days is far past anything the screens show. */
export const OWN_POSTS_MAX_PAGES = 3;

export interface OwnPostLike {
  createdTime: string | null;
  likeCount: number | null;
  commentCount: number | null;
}

export interface OwnPostsSummary {
  count: number;
  /** When each post in the window was made (ISO), newest first: the strip's days. */
  times: string[];
  likes: number;
  comments: number;
}

export const emptyOwnPosts = (): OwnPostsSummary => ({
  count: 0,
  times: [],
  likes: 0,
  comments: 0,
});

/**
 * Pure: adds one page of posts made since `since` to the summary. A post with no readable time
 * isn't counted (it can't go on a day). `older` is true once the page reached posts older than
 * the window: newest first, so no later page can have any in it.
 */
export function addOwnPosts(
  summary: OwnPostsSummary,
  page: readonly OwnPostLike[],
  since: Date,
): { summary: OwnPostsSummary; older: boolean } {
  let older = false;
  const next = { ...summary, times: [...summary.times] };
  for (const p of page) {
    const t = p.createdTime ? Date.parse(p.createdTime) : Number.NaN;
    if (Number.isNaN(t)) continue;
    if (t < since.getTime()) {
      older = true;
      continue;
    }
    next.count += 1;
    next.times.push(new Date(t).toISOString());
    next.likes += Math.max(0, p.likeCount ?? 0);
    next.comments += Math.max(0, p.commentCount ?? 0);
  }
  return { summary: next, older };
}
