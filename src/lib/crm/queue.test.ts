import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceClient } from "@/lib/supabase/service";

const captureServerEvent = vi.fn<(input: unknown) => Promise<void>>(async () => undefined);
vi.mock("@/lib/posthog-server", () => ({
  captureServerEvent: (input: unknown) => captureServerEvent(input),
}));

const { posthogProperties, queueCrmEvent } = await import("./queue");

/** A crm_events table whose upsert returns `inserted` rows (none when the dedupe key exists). */
function fakeDb(result: { data: { id: string }[] | null; error: { message: string } | null }) {
  const upsert = vi.fn(() => ({ select: vi.fn(async () => result) }));
  const from = vi.fn(() => ({ upsert }));
  return { db: { from } as unknown as ServiceClient, upsert };
}

beforeEach(() => captureServerEvent.mockClear());

describe("queueCrmEvent → PostHog", () => {
  it("sends a newly queued event once, on the user id, with allowlisted properties only", async () => {
    const { db, upsert } = fakeDb({ data: [{ id: "e1" }], error: null });
    await queueCrmEvent(db, {
      event: "connect_failed",
      userId: "u1",
      orgId: "o1",
      details: { platform: "instagram", connect_error: "no_account", email: "a@b.c" },
      note: { title: "Note", body: "the owner's own words" },
      dedupeKey: "connect_failed:t1",
    });
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ dedupe_key: "connect_failed:t1:u1" }),
      {
        onConflict: "dedupe_key",
        ignoreDuplicates: true,
      },
    );
    expect(captureServerEvent).toHaveBeenCalledTimes(1);
    expect(captureServerEvent).toHaveBeenCalledWith({
      distinctId: "u1",
      event: "connect_failed",
      properties: { organization_id: "o1", platform: "instagram", connect_error: "no_account" },
    });
  });

  it("sends nothing when the event was already queued (no row inserted)", async () => {
    const { db } = fakeDb({ data: [], error: null });
    await queueCrmEvent(db, { event: "signed_up", userId: "u1", orgId: null, dedupeKey: "s" });
    expect(captureServerEvent).not.toHaveBeenCalled();
  });

  it("sends nothing for fields-only events", async () => {
    const { db } = fakeDb({ data: [{ id: "e1" }], error: null });
    await queueCrmEvent(db, { event: "referral_link", userId: "u1", orgId: "o1", dedupeKey: "r" });
    expect(captureServerEvent).not.toHaveBeenCalled();
  });

  it("a failed insert throws as before and sends nothing", async () => {
    const { db } = fakeDb({ data: null, error: { message: "boom" } });
    await expect(
      queueCrmEvent(db, { event: "signed_up", userId: "u1", orgId: null, dedupeKey: "s" }),
    ).rejects.toThrow("crm: queueing signed_up failed: boom");
    expect(captureServerEvent).not.toHaveBeenCalled();
  });
});

describe("posthogProperties", () => {
  it("keeps ids, plans, platforms, counts and codes; drops everything else", () => {
    expect(
      posthogProperties({
        orgId: null,
        details: { from_plan: "starter", days_inactive: 3, old_email: "x@y.z", locations: "2" },
      }),
    ).toEqual({ from_plan: "starter", days_inactive: 3 });
  });
});
