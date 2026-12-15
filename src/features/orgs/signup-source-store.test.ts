import { beforeEach, describe, expect, it, vi } from "vitest";

const jar = new Map<string, string>();
const captureException = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@sentry/nextjs", () => ({ captureException }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
  }),
  headers: async () => new Headers(),
}));

import type { ServiceClient } from "@/lib/supabase/service";
import { recordSignupSource } from "./signup-source-store";

const upsert = vi.fn();
const from = vi.fn(() => ({ upsert }));
const db = { from } as unknown as ServiceClient;

beforeEach(() => {
  jar.clear();
  vi.clearAllMocks();
  upsert.mockResolvedValue({ error: null });
});

describe("recordSignupSource", () => {
  it("stores the first visit once, leaving an earlier row alone", async () => {
    jar.set("waggle_arrival", '{"utm_source":"google","gclid":"Cj0","landing_path":"/pricing"}');
    jar.set("waggle_utm", '{"utm_source":"later"}');
    await recordSignupSource(db, "u1");
    expect(from).toHaveBeenCalledWith("signup_sources");
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "u1",
        utm_source: "google",
        gclid: "Cj0",
        landing_path: "/pricing",
      }),
      { onConflict: "user_id", ignoreDuplicates: true },
    );
  });

  it("someone who opted out after arriving: no click ids", async () => {
    jar.set("waggle_arrival", '{"utm_source":"meta","fbclid":"Iw1"}');
    jar.set("waggle_no_ads", "1");
    await recordSignupSource(db, "u1");
    expect(upsert.mock.calls[0]![0]).toMatchObject({ utm_source: "meta", fbclid: null });
  });

  it("a failed write never stops the sign-up", async () => {
    upsert.mockResolvedValue({ error: { message: "down" } });
    await expect(recordSignupSource(db, "u1")).resolves.toBeUndefined();
    expect(captureException).toHaveBeenCalledOnce();
  });
});
