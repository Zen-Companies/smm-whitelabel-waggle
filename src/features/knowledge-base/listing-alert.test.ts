import { describe, expect, it } from "vitest";
import { alertDay, alertDue, alertPlacesTrouble } from "./listing-alert";
import type { ServiceClient } from "@/lib/supabase/service";

describe("alertDue", () => {
  const day = alertDay(new Date("2026-12-11T15:00:00Z"));

  it("once per kind per day", () => {
    expect(day).toBe("2026-12-11");
    expect(alertDue(null, "auth", day)).toBe(true);
    expect(alertDue({ auth: "2026-12-11" }, "auth", day)).toBe(false);
    // Another kind the same day is told too; the same kind again the next day.
    expect(alertDue({ auth: "2026-12-11" }, "quota", day)).toBe(true);
    expect(alertDue({ auth: "2026-12-10" }, "auth", day)).toBe(true);
  });
});

describe("alertPlacesTrouble", () => {
  // A db that would fail the test if touched.
  const db = new Proxy(
    {},
    {
      get() {
        throw new Error("db touched");
      },
    },
  ) as unknown as ServiceClient;

  it("errors staff can't fix (a 5xx, a timeout, not Google's) alert nothing", async () => {
    const { PlacesError } = await import("@/lib/places/types");
    expect(await alertPlacesTrouble({ db }, new PlacesError("x", 503, null))).toBe(false);
    expect(await alertPlacesTrouble({ db }, new Error("timeout"))).toBe(false);
  });
});
