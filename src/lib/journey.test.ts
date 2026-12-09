import { describe, expect, it, vi } from "vitest";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
const { journeyRow, screenOfPath } = await import("./journey");

describe("screenOfPath (P0 D2, 1 Dec)", () => {
  it("names the onboarding screens", () => {
    expect(screenOfPath("/connect")).toEqual({ screen: "welcome", part: null });
    expect(screenOfPath("/plan?start=team")).toEqual({ screen: "plan", part: null });
    // The plan picker says which wording they saw (2 Dec).
    expect(screenOfPath("/connect-more?connect=tiktok")).toEqual({
      screen: "plan",
      part: "platforms",
    });
    expect(screenOfPath("/connect-more?why=ai")).toEqual({ screen: "plan", part: "worker_bee" });
    expect(screenOfPath("/today")).toEqual({ screen: "today", part: null });
  });
  it("keeps setup's part, and only a plain one", () => {
    expect(screenOfPath("/setup?screen=connect")).toEqual({ screen: "setup", part: "connect" });
    expect(screenOfPath("/setup")).toEqual({ screen: "setup", part: null });
    expect(screenOfPath("/setup?screen=<script>")).toEqual({ screen: "setup", part: null });
  });
  it("other pages aren't a step", () => {
    expect(screenOfPath("/inbox")).toBeNull();
    expect(screenOfPath("/settings/accounts")).toBeNull();
    expect(screenOfPath("")).toBeNull();
  });
});

describe("journeyRow", () => {
  it("keeps a once key short and fills the rest", () => {
    const row = journeyRow(
      { userId: "u", step: "screen_viewed", details: { screen: "welcome" }, once: "x".repeat(200) },
      new Date("2026-12-01T10:00:00Z"),
    );
    expect(row.once_key).toHaveLength(120);
    expect(row).toMatchObject({
      user_id: "u",
      step: "screen_viewed",
      organization_id: null,
      tenant_id: null,
      at: "2026-12-01T10:00:00.000Z",
    });
  });
});
