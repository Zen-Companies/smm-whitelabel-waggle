import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/service", () => ({ getServiceClient: vi.fn() }));
vi.mock("./stripe-client", () => ({ getStripe: () => null }));

const { okPath, safeReturnPath } = await import("./card-check-return");

describe("the card check's way back", () => {
  it("only goes to a path on this site", () => {
    expect(safeReturnPath("/welcome?upgrade=nudge&checkout=cancelled")).toBe(
      "/welcome?upgrade=nudge&checkout=cancelled",
    );
    expect(safeReturnPath("//evil.example/x")).toBeNull();
    expect(safeReturnPath("/\\evil.example")).toBeNull();
    expect(safeReturnPath("https://evil.example/")).toBeNull();
    expect(safeReturnPath("/a b")).toBeNull();
    expect(safeReturnPath(null)).toBeNull();
  });

  it("fills the Checkout Session id into the success page", () => {
    expect(okPath("/welcome?upgrade=nudge&checkout=done&session_id=SESSION_ID", "cs_test_abc")).toBe(
      "/welcome?upgrade=nudge&checkout=done&session_id=cs_test_abc",
    );
    expect(okPath("https://evil.example/?session_id=SESSION_ID", "cs_test_abc")).toBeNull();
  });
});
