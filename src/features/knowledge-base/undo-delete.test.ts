import { describe, expect, it } from "vitest";
import {
  deletedLine,
  deletedTopicSchema,
  toDeletedTopic,
  UNDO_DELETE_MS,
  undoRowIndex,
} from "./undo-delete";

const row = (id: string, createdAt: string) => ({ id, createdAt });
const rows = [
  row("a", "2026-12-01T10:00:00.000000+00:00"),
  row("b", "2026-12-02T10:00:00.000000+00:00"),
  row("c", "2026-12-04T10:00:00.000000+00:00"),
];
const deleted = { id: "x", createdAt: "2026-12-03T10:00:00.123456+00:00", deletedAt: 1_000 };

describe("Delete topic, undo in place (8 Dec)", () => {
  it("puts the undo line in the deleted topic's place", () => {
    expect(undoRowIndex(rows, deleted, 1_000)).toBe(2);
    expect(undoRowIndex(rows, { ...deleted, createdAt: "2026-11-01T00:00:00Z" }, 1_000)).toBe(0);
    expect(undoRowIndex(rows, { ...deleted, createdAt: "2026-12-09T00:00:00Z" }, 1_000)).toBe(3);
    expect(undoRowIndex([], deleted, 1_000)).toBe(0);
  });

  it("goes away after a few seconds", () => {
    expect(undoRowIndex(rows, deleted, 1_000 + UNDO_DELETE_MS - 1)).toBe(2);
    expect(undoRowIndex(rows, deleted, 1_000 + UNDO_DELETE_MS)).toBeNull();
  });

  it("goes away once the topic is back", () => {
    expect(undoRowIndex([...rows, row("x", deleted.createdAt)], deleted, 1_000)).toBeNull();
  });

  it("says the approved line", () => {
    expect(deletedLine("Parking")).toBe('Deleted "Parking".');
  });

  it("hands back the whole topic, valid for Undo", () => {
    const topic = toDeletedTopic({
      id: "5f0c7c1e-2a6b-4c1e-9d43-0a1b2c3d4e5f",
      title: "Parking",
      content: "Free on the street after 6pm.",
      created_at: "2026-12-03T10:00:00.123456+00:00",
      needs_check: true,
      found_kind: "answer",
      found_source: "facebook_page",
      found_catch_up_id: null,
      checked_at: null,
      checked_by: null,
    });
    expect(topic.createdAt).toBe("2026-12-03T10:00:00.123456+00:00");
    expect(deletedTopicSchema.safeParse(topic).success).toBe(true);
  });

  it("a Try it first fact can be put back too (review fix 6)", () => {
    const topic = toDeletedTopic({
      id: "5f0c7c1e-2a6b-4c1e-9d43-0a1b2c3d4e5f",
      title: "Prices",
      content: "Custom cakes from $45",
      created_at: "2026-12-15T10:00:00.123456+00:00",
      needs_check: true,
      found_kind: "price",
      found_source: "owner_demo",
      found_catch_up_id: null,
      checked_at: null,
      checked_by: null,
    });
    expect(deletedTopicSchema.safeParse(topic).success).toBe(true);
  });

  it("refuses a made-up shape", () => {
    expect(
      deletedTopicSchema.safeParse({
        id: "not-a-uuid",
        title: "",
        content: "x",
        createdAt: "yesterday",
        needsCheck: false,
        foundKind: "gossip",
        foundSource: null,
        foundCatchUpId: null,
        checkedAt: null,
        checkedBy: null,
      }).success,
    ).toBe(false);
  });
});
