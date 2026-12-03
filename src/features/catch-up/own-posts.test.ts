import { describe, expect, it } from "vitest";
import { addOwnPosts, emptyOwnPosts } from "./own-posts";

const since = new Date("2026-11-04T10:00:00Z");

describe("addOwnPosts", () => {
  it("counts posts in the window with their days, likes and comments", () => {
    const { summary, older } = addOwnPosts(
      emptyOwnPosts(),
      [
        { createdTime: "2026-12-03T09:00:00Z", likeCount: 4, commentCount: 2 },
        { createdTime: "2026-11-20T09:00:00Z", likeCount: null, commentCount: 1 },
      ],
      since,
    );
    expect(summary).toEqual({
      count: 2,
      times: ["2026-12-03T09:00:00.000Z", "2026-11-20T09:00:00.000Z"],
      likes: 4,
      comments: 3,
    });
    expect(older).toBe(false);
  });
  it("stops at posts older than the window and skips undated ones", () => {
    const first = addOwnPosts(
      emptyOwnPosts(),
      [{ createdTime: "2026-12-01T00:00:00Z", likeCount: 1, commentCount: 0 }],
      since,
    );
    const { summary, older } = addOwnPosts(
      first.summary,
      [
        { createdTime: null, likeCount: 9, commentCount: 9 },
        { createdTime: "nope", likeCount: 9, commentCount: 9 },
        { createdTime: "2026-10-01T00:00:00Z", likeCount: 9, commentCount: 9 },
      ],
      since,
    );
    expect(summary.count).toBe(1);
    expect(summary.likes).toBe(1);
    expect(older).toBe(true);
    // The first summary is left as it was.
    expect(first.summary.times).toHaveLength(1);
  });
});
