import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/service", () => ({ getServiceClient: () => ({}) }));

const { placesFor, usingLine } = await import("./platforms-hook");
const { PLATFORM_IDS } = await import("@/lib/social/platforms");

// Production's switches on 2 Dec: X, Discord, Reddit and Snapchat Coming soon, the rest on.
const SOON = new Set(["twitter", "discord", "reddit", "snapchat"]);
const prod = (id: string) => (SOON.has(id) ? "soon" : "available");

describe("the plan picker's places (Febron, 2 Dec)", () => {
  it("counts every place a plan's accounts cover, Coming soon included: 21 in production", () => {
    const places = placesFor(PLATFORM_IDS, prod, new Set(["instagram"]));
    expect(places).toHaveLength(21);
    expect(places.map((p) => p.id)).not.toContain("phone");
    expect(places.map((p) => p.id)).not.toContain("sms");
    expect(places[0]).toEqual({ id: "instagram", state: "connected" });
    expect(places.at(-1)?.state).toBe("soon");
    expect(usingLine(1, 21)).toBe("You’re using 1 of 21 places customers message you");
    // From setup's saved posts (6a, 4 Dec): where customers find you.
    expect(usingLine(1, 21, "find")).toBe("You’re using 1 of 21 places customers find you");
  });

  it("leaves out a place staff hid", () => {
    const hidden = (id: string) => (id === "pinterest" ? "hidden" : prod(id));
    expect(placesFor(PLATFORM_IDS, hidden, new Set())).toHaveLength(20);
  });
});
