import { describe, expect, it } from "vitest";
import { kindOf } from "../limits";
import { TOOLS, toolByName } from "./registry";

// The registry is the contract with Claude, ChatGPT and Grok (docs/mcp/PLAN.md §3).
describe("MCP tool registry", () => {
  it("has the 34 planned tools, unique snake_case names, a title and a description each", () => {
    expect(TOOLS.map((t) => t.name).sort()).toEqual(
      [
        "add_answer",
        "apply_listing_change",
        "apply_post_change",
        "approve_reply",
        "create_upload_link",
        "cancel_post",
        "create_post",
        "duplicate_post",
        "get_analytics",
        "get_conversation",
        "get_google_listing",
        "get_post_performance",
        "get_setup_status",
        "get_week",
        "hide_comment",
        "list_brands",
        "list_inbox",
        "list_leads",
        "list_pinterest_boards",
        "list_posts",
        "move_lead",
        "preview_listing_change",
        "preview_post",
        "preview_post_edit",
        "preview_post_move",
        "preview_text_fix",
        "resolve_item",
        "run_week_check",
        "save_business_info",
        "save_voice",
        "search_knowledge",
        "undo_reply",
        "update_answer",
        "write_reply",
      ].sort(),
    );
    for (const t of TOOLS) {
      expect(t.name).toMatch(/^[a-z]+(_[a-z]+)*$/);
      expect(t.title.length).toBeGreaterThan(3);
      expect(t.description.length).toBeGreaterThan(40);
    }
  });

  it("annotations match what a tool does", () => {
    for (const t of TOOLS) {
      if (t.access === "read") {
        expect(t.annotations, t.name).toMatchObject({ readOnlyHint: true, destructiveHint: false });
      } else {
        expect(t.annotations.readOnlyHint, t.name).toBe(false);
      }
      // Anything that reaches Instagram/Facebook is destructive, so hosts ask the user first.
      if (t.annotations.openWorldHint) expect(t.annotations.destructiveHint, t.name).toBe(true);
    }
    const publicActions = TOOLS.filter((t) => t.annotations.openWorldHint).map((t) => t.name);
    expect(publicActions.sort()).toEqual(
      [
        "apply_listing_change",
        "apply_post_change",
        "approve_reply",
        "cancel_post",
        "create_post",
        "hide_comment",
        "write_reply",
      ].sort(),
    );
  });

  it("every tool but list_brands is brand-scoped, and none takes a user or tenant id", () => {
    for (const t of TOOLS) {
      const keys = Object.keys(t.input.shape);
      if (t.name === "list_brands") expect(keys).toEqual([]);
      else expect(keys, t.name).toContain("brand_id");
      expect(
        keys.some((k) => /user|tenant/.test(k)),
        t.name,
      ).toBe(false);
    }
  });

  it("tools that return customer text say it is untrusted", () => {
    for (const t of TOOLS) {
      const json = JSON.stringify(t.output.toJSONSchema());
      if (json.includes("customer_text")) expect(t.description, t.name).toMatch(/untrusted/i);
    }
  });

  it("schemas convert to JSON Schema (what clients see in tools/list)", () => {
    for (const t of TOOLS) {
      expect(() => t.input.toJSONSchema(), t.name).not.toThrow();
      expect(() => t.output.toJSONSchema(), t.name).not.toThrow();
    }
  });
});

it("every act tool names the role ability it needs (T58)", () => {
  for (const t of TOOLS) {
    if (t.access === "act") expect(t.ability, t.name).toBeDefined();
    else expect(t.ability, t.name).toBeUndefined();
  }
});

it("changes to posts are two steps: previews save in Waggle only, one tool applies them (send)", () => {
  for (const name of [
    "preview_post_edit",
    "preview_post_move",
    "preview_text_fix",
    "duplicate_post",
  ]) {
    const t = toolByName(name)!;
    expect(t.annotations, name).toMatchObject({ openWorldHint: false, readOnlyHint: false });
    expect(t.description, name).toMatch(/apply_post_change|create_post/);
    expect(Object.keys(t.output.shape), name).toContain("confirmation");
  }
  expect(kindOf(toolByName("apply_post_change")!)).toBe("send");
  expect(kindOf(toolByName("duplicate_post")!)).toBe("act");
  expect(kindOf(toolByName("get_week")!)).toBe("read");
  expect(toolByName("run_week_check")!.ability).toBe("replies.approve");
});

it("setup tools: status reads; business info and voice need brand.settings and stay in Waggle", () => {
  expect(toolByName("get_setup_status")!.access).toBe("read");
  for (const name of ["save_business_info", "save_voice"]) {
    const t = toolByName(name)!;
    expect(t.ability, name).toBe("brand.settings");
    expect(t.annotations, name).toMatchObject({ openWorldHint: false, readOnlyHint: false });
    expect(t.description, name).toMatch(/to check/);
    expect(kindOf(t), name).toBe("act");
  }
  expect(toolByName("save_business_info")!.description).toMatch(/never guess or invent prices/);
  expect(toolByName("save_voice")!.description).toMatch(/style only, never for facts/);
});

it("Google listing changes are two steps: the preview stays in Waggle, apply sends (T88)", () => {
  const preview = toolByName("preview_listing_change")!;
  expect(preview.annotations).toMatchObject({ openWorldHint: false, readOnlyHint: false });
  expect(preview.description).toMatch(/apply_listing_change/);
  expect(preview.description).toMatch(/never invent/);
  expect(Object.keys(preview.output.shape)).toContain("confirmation");
  const apply = toolByName("apply_listing_change")!;
  expect(kindOf(apply)).toBe("send");
  expect(apply.annotations.destructiveHint).toBe(true);
  for (const t of [preview, apply]) expect(t.ability, t.name).toBe("brand.settings");
  expect(toolByName("get_google_listing")!.access).toBe("read");
});
